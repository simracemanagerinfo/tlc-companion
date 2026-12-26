import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Store} from '../store.mjs';
import {normalizeSnapshot,project,resolveRelation,questKey} from '../core.mjs';
function sample(overrides={}){
  return {schemaVersion:1,gameBuild:'synthetic-8',formatVersion:31,savedAt:'2026-01-01T10:00:00Z',source:'save',contentHash:'1'.repeat(64),worldKey:null,
    quests:[{id:'secret-parent',assetType:'Synthetic',status:'completed',rawStatus:'Completed',tasks:[{key:'secret-task-A',value:0},{key:'secret-task-B',value:4294967295}]},
      {id:'secret-other',assetType:'Synthetic',status:'inProgress',rawStatus:'InProgress',tasks:[{key:'secret-task-C',value:1}]}],
    discoveries:{locations:['secret-dock-A','secret-dock-B'],items:[],professions:[],gameVersions:[]},scans:[],locations:[],playerPosition:null,shipPosition:null,warnings:[],...overrides};
}
const input=(taskKey,overrides={})=>({poiKey:'0',questKey:'0',taskKey,role:'action',evidence:'Synthetic observation',...overrides});
test('task observations expose raw value only, never infer from parent completion or value',()=>{
  const v=project(normalizeSnapshot(sample()),[],{language:'it',spoilers:true});
  assert.equal(v.quests[0].status,'completed');
  assert.deepEqual(v.quests[0].tasks,[
    {key:'0',label:'Obiettivo 01',rawValue:0,status:'unknown'},
    {key:'1',label:'Obiettivo 02',rawValue:4294967295,status:'unknown'}
  ]);
  assert.ok(!JSON.stringify(v).includes('secret'));
  const en=project(normalizeSnapshot(sample()),[],{language:'en',spoilers:true});
  assert.equal(en.quests[0].tasks[0].label,'Objective 01');
});
test('identity distinguishes whole quest and multiple task relations; task actions suppress aggregate count',()=>{
  const db=new Store(':memory:'),{worldId:id}=db.import(sample());
  const whole=db.annotate(id,input(null)),a=db.annotate(id,input('0')),b=db.annotate(id,input('1'));
  assert.notEqual(a,b);assert.throws(()=>db.annotate(id,input('1')),/duplicate_relation/);
  let loc=db.view(id,{}).locations[0];
  assert.equal(loc.entries.length,3);assert.equal(loc.known,2);assert.equal(loc.unknown,2);assert.equal(loc.done,0);assert.equal(loc.percentage,null);
  assert.deepEqual(loc.entries.filter(e=>e.taskSpecific).map(e=>e.rawValue),[0,4294967295]);
  db.remove(id,whole);const v=db.view(id,{});
  assert.equal(v.locations[0].known,2);assert.equal(v.globalQuests.length,2,'a single task never classifies the entire quest as local');
  assert.equal(db.undoRemove(id,whole),true);assert.equal(db.view(id,{}).locations[0].known,2);
  assert.equal(db.view(id,{}).globalQuests.length,1);db.close();
});
test('reordered snapshot uses stable raw identity; stale ordinal mutations rejected',()=>{
  const db=new Store(':memory:'),original=sample(),{worldId:id}=db.import(original);
  const oldRef={worldId:id,revision:db.view(id,{}).revision};
  db.assertProjection(id,oldRef);db.annotate(id,input('0'));
  const a={...original.quests[0],tasks:[{...original.quests[0].tasks[1],value:9},{...original.quests[0].tasks[0],value:7}]};
  const next=sample({contentHash:'2'.repeat(64),savedAt:'2026-01-01T10:01:00Z',
    quests:[original.quests[1],a],discoveries:{...original.discoveries,locations:[...original.discoveries.locations].reverse()}});
  assert.equal(db.import(next,{worldId:id}).needsNewWorld,undefined);
  assert.throws(()=>db.assertProjection(id,oldRef),/stale_snapshot/);
  const v=db.view(id,{});assert.equal(v.locations[0].entries.length,0);
  const r=v.locations[1].entries[0];assert.equal(r.questKey,'1');assert.equal(r.taskKey,'1');assert.equal(r.rawValue,7);
  assert.equal(r.status,'unknown');assert.ok(!JSON.stringify(v).includes('secret-task'));
  const ref={worldId:id,revision:v.revision};db.assertProjection(id,ref);
  assert.throws(()=>db.assertProjection(id,{...ref,worldId:'wrong-world'}),/stale_snapshot/);
  assert.throws(()=>db.assertProjection(id,{worldId:id,revision:null}),/stale_snapshot/);
  db.close();
});
test('missing recorded task is retained as an unknown relation without leaking its ID or an old value',()=>{
  const db=new Store(':memory:'),original=sample(),{worldId:id}=db.import(original);
  db.annotate(id,input('1'));
  const next=sample({contentHash:'3'.repeat(64),savedAt:'2026-01-01T10:01:00Z',quests:[{...original.quests[0],tasks:[original.quests[0].tasks[0]]},original.quests[1]]});
  db.import(next,{worldId:id});const loc=db.view(id,{}).locations[0],r=loc.entries[0];
  assert.equal(r.taskSpecific,true);assert.equal(r.taskAvailable,false);assert.equal(r.taskKey,null);assert.equal(r.taskLabel,null);assert.equal(r.rawValue,null);
  assert.equal(loc.unknown,1);assert.equal(loc.done,0);assert.ok(!JSON.stringify(loc).includes('secret-task-B'));db.close();
});
test('task correction duplicate is atomic; remove and undo are task-specific',()=>{
  const db=new Store(':memory:'),{worldId:id}=db.import(sample());
  const a=db.annotate(id,input('0')),b=db.annotate(id,input('1'));
  assert.throws(()=>db.amend(id,a,input('1')),/duplicate_relation/);
  assert.deepEqual(db.relations(id).map(r=>r.id),[a,b]);
  db.amend(id,a,input('1',{role:'turnIn'}));assert.equal(db.view(id,{}).locations[0].known,1);
  assert.equal(db.undoRemove(id,a),true);assert.equal(db.view(id,{}).locations[0].known,2);
  assert.deepEqual(db.relations(id).map(r=>r.id),[a,b]);
  assert.equal(db.remove(id,b),true);assert.equal(db.remove(id,b),false);assert.equal(db.view(id,{}).locations[0].known,1);
  assert.equal(db.undoRemove(id,b),true);assert.equal(db.view(id,{}).locations[0].known,2);db.close();
});
test('undo successive corrections in reverse order; never leave two active replacements',()=>{
  const db=new Store(':memory:'),{worldId:id}=db.import(sample());
  const original=db.annotate(id,input('0'));db.amend(id,original,input('1'));
  const middle=db.relations(id)[0].id;db.amend(id,middle,input('1',{role:'observation'}));
  assert.equal(db.undoRemove(id,original),false);
  assert.equal(db.relations(id).length,1);assert.equal(db.relations(id)[0].role,'observation');
  assert.equal(db.undoRemove(id,middle),true);assert.equal(db.undoRemove(id,original),true);
  assert.equal(db.relations(id).length,1);assert.equal(db.relations(id)[0].id,original);assert.equal(db.relations(id)[0].taskKey,'secret-task-A');db.close();
});
test('raw or nonexistent task key cannot be selected, unrecognized quest is not exposed',()=>{
  const s=normalizeSnapshot(sample());
  for(const key of ['secret-task-A','9','missing',1]) assert.throws(()=>resolveRelation(s,input(key)),/invalid_relation/);
  const unrelated={...resolveRelation(s,input('0')),id:'synthetic-unrelated',questKey:'not-observed'};
  assert.equal(project(s,[unrelated]).locations[0].entries.length,0);
});
test('even verified relation and coverage certificate cannot turn raw task into completion',()=>{
 const s=normalizeSnapshot(sample()),r={...resolveRelation(s,input('1')),id:'synthetic-verified',source:'verified'};
 const certificate={poiId:s.discoveries.locations[0],build:s.gameBuild,verified:true,evidence:'Synthetic'};
 const l=project(s,[r],{coverage:[certificate]}).locations[0];
 assert.equal(l.unknown,1);assert.equal(l.done,0);assert.equal(l.percentage,null);
});
test('schema migration preserves v1 relation, supports distinct tasks and persists across reopen',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-schema-test-')),file=path.join(root,'local.sqlite');
 try{
  let db=new Store(file);const {worldId:id}=db.import(sample()),whole=db.annotate(id,input(null));db.close();
  const prior=new DatabaseSync(file);prior.exec("DROP INDEX relations_active_v2; CREATE UNIQUE INDEX relations_active ON relations(world,poi_id,quest_key,role,build) WHERE deleted=0; PRAGMA user_version=1;");prior.close();
  db=new Store(file);assert.equal(db.db.prepare('PRAGMA user_version').get().user_version,2);
  assert.equal(db.relations(id)[0].id,whole);db.annotate(id,input('0'));db.annotate(id,input('1'));db.close();
  db=new Store(file);assert.equal(db.relations(id).length,3);assert.equal(db.view(id,{}).locations[0].known,2);db.deleteWorld(id);assert.equal(db.worlds().length,0);db.close();
 }finally{await rm(root,{recursive:true,force:true});}
});
test('refuse newer schema without silently downgrading an existing database',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-schema-test-')),file=path.join(root,'local.sqlite');
 try{
  const prior=new DatabaseSync(file);prior.exec('PRAGMA user_version=999;');prior.close();
  assert.throws(()=>new Store(file),/unsupported_database/);
  const after=new DatabaseSync(file);assert.equal(after.prepare('PRAGMA user_version').get().user_version,999);after.close();
 }finally{await rm(root,{recursive:true,force:true});}
});

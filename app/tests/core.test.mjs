import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSnapshot,chronology,proximityProposals,project,resolveRelation,questKey} from '../core.mjs';
import {Store} from '../store.mjs';
export function makeSnapshot(overrides={}){
  return {schemaVersion:1,gameBuild:'synthetic-8',formatVersion:31,savedAt:'2026-01-01T10:00:00Z',source:'save',
    contentHash:'a'.repeat(64),worldKey:null,quests:[{id:'secret-quest-1',assetType:'Quest',status:'completed',rawStatus:'Completed',tasks:[{key:'0',value:1}]},{id:'secret-quest-2',assetType:'Quest',status:'inProgress',rawStatus:'InProgress',tasks:[]}],
    discoveries:{locations:['secret-locality-1'],items:[],professions:[],gameVersions:[]},scans:[],locations:[{id:'secret-locality-1',x:1,y:2}],playerPosition:{x:1,y:2},shipPosition:null,warnings:[],...overrides};
}
test('schema validates types and duplicate IDs, redacts warning strings',()=>{
  let s=makeSnapshot({warnings:['/secret/file.sav']}); assert.equal(normalizeSnapshot(s).warnings,1);
  assert.throws(()=>normalizeSnapshot({...s,formatVersion:999}),/invalid_snapshot/);
  assert.throws(()=>normalizeSnapshot({...s,quests:[s.quests[0],s.quests[0]]}),/invalid_snapshot/);
});
test('spoiler projection contains no raw names or unknown coordinates',()=>{
  const s=normalizeSnapshot(makeSnapshot({locations:[{id:'secret-unvisited',x:100,y:100},{id:'secret-locality-1',x:1,y:2}]}));
  const v=project(s); assert.equal(v.locations.length,1); assert.ok(!JSON.stringify(v).includes('secret'));
});
test('partial catalog never claims 100%, role excludes activation/turn-in/observation',()=>{
  const s=normalizeSnapshot(makeSnapshot());
  const r={id:'synthetic',poiId:s.discoveries.locations[0],questKey:questKey(s.quests[0]),source:'manual',build:s.gameBuild,evidence:'Observed',role:'action',taskKey:null};
  assert.equal(project(s,[r]).locations[0].done,1);
  assert.equal(project(s,[r]).locations[0].percentage,null);
  for(const role of ['activation','turnIn','observation']) assert.equal(project(s,[{...r,role}]).locations[0].known,0);
  assert.equal(project(s,[{...r,taskKey:'0'}]).locations[0].unknown,1);
  assert.equal(project(s,[{...r,build:'old-build'}]).locations[0].known,0);
});
test('zero known never full; explicit verified coverage needed',()=>{
  const s=normalizeSnapshot(makeSnapshot());
  assert.equal(project(s,[],{coverage:[{poiId:s.discoveries.locations[0],build:s.gameBuild,verified:true,evidence:'test'}]}).locations[0].percentage,null);
});
test('rollback, regression, incompatible world separate timelines',()=>{
  const a=normalizeSnapshot(makeSnapshot());
  assert.equal(chronology(a,a).safe,false);
  const b={...a,savedAt:'2026-01-01T10:01:00Z'};
  assert.equal(chronology(a,b).safe,true);
  assert.equal(chronology({...a,worldKey:'1'},{...b,worldKey:'2'}).safe,false);
  assert.equal(chronology(a,{...b,quests:a.quests.slice(1)}).safe,false);
});
test('no proximity proposals without real coordinates and calibrated threshold',()=>{
  const a=normalizeSnapshot(makeSnapshot()),b={...a,savedAt:'2026-01-01T10:01:00Z'};
  assert.deepEqual(proximityProposals(a,b),[]);
  assert.deepEqual(proximityProposals(a,{...b,playerPosition:null},{radius:5,maxSeconds:100}),[]);
});
test('proximity is unverified activation only; multiple POI suppress',()=>{
  const a=normalizeSnapshot(makeSnapshot({quests:[],discoveries:{locations:[],items:[],professions:[],gameVersions:[]},locations:[]}));
  const b={...normalizeSnapshot(makeSnapshot()),savedAt:'2026-01-01T10:01:00Z'};
  assert.equal(proximityProposals(a,b,{radius:5,maxSeconds:100}).length,2);
  assert.ok(proximityProposals(a,b,{radius:5,maxSeconds:100}).every(p=>p.role==='activation'&&p.confidence==='unverified'));
  assert.deepEqual(proximityProposals(a,{...b,locations:[...b.locations,{id:'other',x:2,y:2}]},{radius:5,maxSeconds:100}),[]);
});
test('database import dedup, manually confirmed same timeline, rollback guard',()=>{
  const db=new Store(':memory:'),raw=makeSnapshot();
  const first=db.import(raw),id=first.worldId;
  assert.equal(db.import(raw,{worldId:id}).duplicate,true);
  assert.equal(db.import({...raw,contentHash:'b'.repeat(64),savedAt:'2026-01-01T10:01:00Z'},{worldId:id}).duplicate,false);
  assert.equal(db.import({...raw,contentHash:'c'.repeat(64)},{worldId:id}).needsNewWorld,true);
  const p=db.view(id,{spoilers:true,language:'it'});assert.equal(p.locations.length,1);
  db.close();
});
test('database manual correction, duplicate guard, reversible removal; no hidden evidence in spoiler mode',()=>{
  const db=new Store(':memory:'),id=db.import(makeSnapshot()).worldId;
  const input={poiKey:'0',questKey:'0',role:'action',evidence:'PERSONAL NOTE'};
  db.annotate(id,input); assert.throws(()=>db.annotate(id,input),/duplicate_relation/);
  let p=db.view(id,{spoilers:true});assert.equal(p.locations[0].done,1);assert.ok(!JSON.stringify(p).includes('PERSONAL NOTE'));
  const r=p.locations[0].entries[0];db.remove(id,r.relationId);assert.equal(db.view(id,{}).locations[0].known,0);
  assert.equal(db.undoRemove(id,r.relationId),true);assert.equal(db.view(id,{}).locations[0].known,1);
  db.amend(id,r.relationId,{...input,role:'activation'});assert.equal(db.view(id,{}).locations[0].known,0);
  assert.equal(db.undoRemove(id,r.relationId),true);assert.equal(db.view(id,{}).locations[0].known,1);assert.equal(db.view(id,{}).locations[0].entries.length,1);
  db.deleteWorld(id);assert.equal(db.worlds().length,0);db.close();
});
test('manual action must carry explicit local observation',()=>assert.throws(()=>resolveRelation(normalizeSnapshot(makeSnapshot()),{poiKey:'0',questKey:'0',role:'action'}),/evidence_required/));
test('private aliases are reversible and never alter identifiers',()=>{
  const db=new Store(':memory:'),id=db.import(makeSnapshot()).worldId;
  assert.equal(db.view(id,{spoilers:true}).locations[0].label,'Località 01');
  db.rename(id,'0','My known place');
  assert.equal(db.view(id,{spoilers:true}).locations[0].label,'My known place');
  db.annotate(id,{poiKey:'0',questKey:'0',role:'action',evidence:'observed'});
  db.rename(id,'0','');
  assert.equal(db.view(id,{spoilers:true}).locations[0].label,'Località 01');
  assert.equal(db.view(id,{spoilers:true}).locations[0].known,1);
  db.close();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,truncate,readdir,rm,rename,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {WATCHKEEPER_MAX_BYTES,readStableWatchkeeper,readWatchkeeperSummary,summarizeWatchkeeper,WatchkeeperMemory} from '../watchkeeperReader.mjs';
// Synthetic export, no captured game data or third-party assets.
const data=(patch={})=>({at:1798280000,seq:10,session:'1798279980',
  player:{x:123456,y:234567,z:345678},boat:{x:456789,y:567890,z:678901},
  quests:[{id:'DA_Quest_TLC_TEST_PRIVATE',status:'Completed',tasks:[{index:7,value:987654321},{index:8,value:0}]}],...patch});
const expectedKeys=['source','contract','verification','importedAt','questRecords','taskRecords','playerPositionPresent','shipPositionPresent','positionFrame','gameBuildVerified','worldVerified'].sort();
test('compiled validator produces only explicit aggregate allowlist, no source metadata/ID/raw values, coordinates or claimed completion',()=>{
 const s=summarizeWatchkeeper(JSON.stringify(data()),new Date('2026-01-01T10:00:00Z'));
 assert.deepEqual(Object.keys(s).sort(),expectedKeys);
 assert.equal(s.questRecords,1);assert.equal(s.taskRecords,2);assert.equal(s.verification,'unverified');
 assert.equal(s.gameBuildVerified,false);assert.equal(s.worldVerified,false);assert.equal(s.positionFrame,'unverified');
 assert.ok(s.playerPositionPresent&&s.shipPositionPresent);
 const visible=JSON.stringify(s);
 for(const privateValue of ['TLC_TEST_PRIVATE','Completed','987654321','123456','456789','1798279980','1798280000'])assert.ok(!visible.includes(privateValue));
 assert.equal(s.importedAt,'2026-01-01T10:00:00.000Z');
});
test('absent/empty/idle observations remain unavailable not zero; known quest with zero task rows reports zero observed tasks only',()=>{
 for(const patch of [{quests:undefined},{quests:[]},{quests:null},{player:{x:0,y:0,z:0},boat:undefined}]){
  const s=summarizeWatchkeeper(JSON.stringify(data(patch)));assert.equal(s.questRecords,null);assert.equal(s.taskRecords,null);
 }
 const idle=summarizeWatchkeeper(JSON.stringify(data({player:{x:0,y:0,z:0},boat:undefined})));
 assert.equal(idle.playerPositionPresent,false);assert.equal(idle.shipPositionPresent,false);
 const s=summarizeWatchkeeper(JSON.stringify(data({quests:[{id:'DA_Quest_TLC_TEST_A',status:'Completed',tasks:[]}]})));
 assert.equal(s.questRecords,1);assert.equal(s.taskRecords,0);assert.equal(s.verification,'unverified');
});
test('read-only selected stable file imports, leaves hash and directory unchanged',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-wk-test-')),file=path.join(root,'synthetic.json');
 try{
  await writeFile(file,JSON.stringify(data()));const before=createHash('sha256').update(await readFile(file)).digest('hex');
  const summary=await readWatchkeeperSummary(file,{waitMs:20});
  assert.equal(summary.questRecords,1);assert.equal(summary.taskRecords,2);
  assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'),before);assert.deepEqual(await readdir(root),['synthetic.json']);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('bounded input rejects oversize before read, empty, wrong extension and directory',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-wk-test-')),file=path.join(root,'large.json'),empty=path.join(root,'empty.json');
 try{
  await writeFile(file,'{}');await truncate(file,WATCHKEEPER_MAX_BYTES+1);
  await assert.rejects(readStableWatchkeeper(file,{waitMs:5}),{message:'wk_too_large'});
  assert.equal((await stat(file)).size,WATCHKEEPER_MAX_BYTES+1);
  await writeFile(empty,'');await assert.rejects(readStableWatchkeeper(empty,{waitMs:5}),{message:'wk_invalid_file'});
  await assert.rejects(readStableWatchkeeper(path.join(root,'other.txt'),{waitMs:5}),{message:'wk_invalid_file'});
  await assert.rejects(readStableWatchkeeper(path.join(root,'missing.json'),{waitMs:5}),{message:'wk_unavailable'});
 }finally{await rm(root,{recursive:true,force:true});}
});
test('file mutation during settle delay rejects unstable rather than importing a partial packet',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-wk-test-')),file=path.join(root,'unstable.json');
 try{
  await writeFile(file,JSON.stringify(data()));
  const timer=setTimeout(()=>void writeFile(file,JSON.stringify(data({seq:11,quests:[]}))),20);
  try{await assert.rejects(readStableWatchkeeper(file,{waitMs:150}),{message:'wk_unstable'});}finally{clearTimeout(timer);}
 }finally{await rm(root,{recursive:true,force:true});}
});
test('replacement during settle delay cannot be confused with original stable file',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-wk-test-')),file=path.join(root,'selected.json'),other=path.join(root,'replacement.json');
 try{
  await writeFile(file,JSON.stringify(data()));await writeFile(other,JSON.stringify(data({seq:11})));
  const timer=setTimeout(()=>void rename(other,file),20);
  try{await assert.rejects(readStableWatchkeeper(file,{waitMs:150}),{message:'wk_unstable'});}finally{clearTimeout(timer);}
 }finally{await rm(root,{recursive:true,force:true});}
});
test('invalid format, duplicate keys and schema-injected POI all fail with redacted reason',()=>{
 for(const packet of ['{"private":"SENSITIVE_PATH"}',JSON.stringify(data()).replace('"seq":10','"seq":10,"seq":11'),JSON.stringify(data({poiId:'HIDDEN_LOCATION'}))]){
  assert.throws(()=>summarizeWatchkeeper(packet),{message:'wk_invalid'});
 }
});
test('in-memory state preserves last valid summary after invalid selection and forget clears it; no DB or new file',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-wk-test-')),valid=path.join(root,'valid.json'),invalid=path.join(root,'invalid.json');
 try{
  await writeFile(valid,JSON.stringify(data()));await writeFile(invalid,'{"secret":"PRIVATE_FILE_CONTENT"}');
  const memory=new WatchkeeperMemory();assert.deepEqual(memory.view(),{summary:null,error:null,busy:false});
  const first=await memory.importFile(valid,{waitMs:5});assert.equal(first.summary.questRecords,1);
  const second=await memory.importFile(invalid,{waitMs:5});assert.equal(second.error,'wk_invalid');assert.deepEqual(second.summary,first.summary);
  assert.ok(!JSON.stringify(second).includes('PRIVATE_FILE_CONTENT'));
  assert.deepEqual(memory.forget(),{summary:null,error:null,busy:false});
  assert.deepEqual(new WatchkeeperMemory().view(),{summary:null,error:null,busy:false});
  assert.deepEqual((await readdir(root)).sort(),['invalid.json','valid.json']);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('preload exposes only no-argument explicit chooser and forget channels, not arbitrary local paths',async()=>{
 const {runInNewContext}=await import('node:vm');
 const calls=[];let api;
 const preload=await readFile(new URL('../preload.cjs',import.meta.url),'utf8');
 runInNewContext(preload,{require:name=>{
  assert.equal(name,'electron');return {contextBridge:{exposeInMainWorld:(key,value)=>{assert.equal(key,'tlc');api=value;}},
    ipcRenderer:{invoke:(...args)=>{calls.push(args);return Promise.resolve();}}};
 }});
 assert.equal(typeof api.pickWatchkeeper,'function');assert.equal(typeof api.forgetWatchkeeper,'function');
 await api.pickWatchkeeper('arbitrary-path-ignored.json');await api.forgetWatchkeeper();
 assert.deepEqual(calls,[['tlc:watchkeeper-pick'],['tlc:watchkeeper-forget']]);assert(Object.isFrozen(api));
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseWatchkeeperObservation as read } from "../src/integration/watchkeeperObservation.ts";
import { AdapterValidationError, LIMITS } from "../src/integration/eventAdapter.ts";

// All IDs and vectors are synthetic; no captured game data or third-party source.
const BASE = {
  at: 1798280000, seq: 10, session:"1798279980",
  player: {x: 100, y: 200, z: 300, yaw: 2},
  boat: {x: 900, y: 800, z: 700},
  vessel: {arbitrary: "ignored"},
  runner: {arbitrary: "ignored"},
};
const quest = (id="DA_Quest_TLC_TEST_A", status="Completed", tasks=[{index:5,value:23},{index:2,value:0}]) =>
  ({id,status,tasks});
const json = JSON.stringify;
const packet = (patch={}) => json({...BASE, ...patch});
const rejected = (input, code) => assert.throws(()=>read(input), e=>
  e instanceof AdapterValidationError && (!code || e.code===code) && !e.message.includes("TLC_TEST"));

test("selective snapshot import preserves opaque quest ID, task indices and raw value", ()=>{
  const result=read(new TextEncoder().encode(packet({quests:[quest()]})));
  assert.equal(result.source,"watchkeeper-export");
  assert.equal(result.contract,"0.1.0-beta.12");
  assert.equal(result.sourceSession,BASE.session);
  assert.equal(result.sourceSeq,BASE.seq);
  assert.equal(result.exportedAt,new Date(BASE.at*1000).toISOString());
  assert.deepEqual(result.quests,[{id:"DA_Quest_TLC_TEST_A",status:"unknown",
    rawStatus:"Completed",tasks:[{key:"2",value:0},{key:"5",value:23}]}]);
  assert(Object.isFrozen(result.quests[0].tasks));
});
test("no build/world association, no synthetic event time, no coverage or relation", ()=>{
  const result=read(packet({quests:[quest()]}));
  assert.equal(result.gameBuild,null);
  assert.equal(result.worldKey,null);
  assert.equal(result.questSampleAt,null);
  assert.equal(result.coverage,"unknown");
  assert.equal(result.verification,"unverified");
  assert(!Object.hasOwn(result,"events"));
  assert(!Object.hasOwn(result,"relations"));
});
test("position frame unknown; player/boat separate, orientation and unrelated data discarded", ()=>{
  const result=read(packet());
  assert.equal(result.positionFrame,"unverified");
  assert.deepEqual(result.playerPosition,{x:100,y:200,z:300});
  assert.deepEqual(result.shipPosition,{x:900,y:800,z:700});
  assert(!Object.hasOwn(result,"vessel"));
  assert(!Object.hasOwn(result,"runner"));
});
test("cached quest rows in newer pose packets have no per-quest event timestamp", ()=>{
  const a=read(packet({quests:[quest()]}));
  const b=read(packet({seq:11,at:BASE.at+2,player:{x:200,y:300,z:400},quests:[quest()]}));
  assert.notEqual(a.sourceSeq,b.sourceSeq);
  assert.notEqual(a.exportedAt,b.exportedAt);
  assert.deepEqual(a.quests,b.quests);
  assert.equal(a.questSampleAt,null);
  assert.equal(b.questSampleAt,null);
});
test("absent or empty quests remain unavailable, never evidence of zero tasks", ()=>{
  for(const patch of [{},{quests:null},{quests:[]}]){
    const value=read(packet(patch));
    assert.equal(value.quests,null);
    assert.equal(value.coverage,"unknown");
  }
});
test("zero position without boat is conservatively unavailable, not world origin", ()=>{
  const value=read(packet({boat:undefined,player:{x:0,y:0,z:0},quests:[quest()]}));
  assert.equal(value.playerPosition,null);
  assert.equal(value.shipPosition,null);
  assert.equal(value.quests,null);
});
test("unknown raw enum token retained, never mapped to completed", ()=>{
  const value=read(packet({quests:[quest(undefined,"SomeFutureEnum")]}));
  assert.equal(value.quests[0].rawStatus,"SomeFutureEnum");
  assert.equal(value.quests[0].status,"unknown");
});
test("reject unknown root or payload properties; no injected POI relationship", ()=>{
  rejected(packet({gameBuild:"656598"}),"schema");
  rejected(packet({quests:[{...quest(),poiId:"synthetic-poi"}]}),"schema");
  rejected(packet({quests:[quest(undefined,undefined,[{index:1,value:20,poiId:"synthetic-poi"}])]}),"schema");
});
test("reject malformed quest ids, duplicate quest/task index, out-of-range values", ()=>{
  rejected(packet({quests:[quest("path/DA_Quest_TLC_TEST_A")]}),"schema");
  rejected(packet({quests:[quest(),quest()]}),"schema");
  rejected(packet({quests:[quest(undefined,undefined,[{index:1,value:5},{index:1,value:5}])]}),"schema");
  rejected(packet({quests:[quest(undefined,undefined,[{index:256,value:0}])]}),"schema");
  rejected(packet({quests:[quest(undefined,undefined,[{index:2,value:0x100000000}])]}),"schema");
});
test("reject invalid timestamp, sequence, session and nonfinite/partial position", ()=>{
  rejected(packet({at:0}),"schema");
  rejected(packet({seq:Number.MAX_SAFE_INTEGER+1}),"schema");
  rejected(packet({session:123}),"schema");
  rejected(packet({player:{x:1,y:2}}),"schema");
  rejected(packet().replace('"x":100','"x":1e9999'),"schema");
});
test("bounded JSON preflight rejects duplicate key (including escaped), deep, huge and truncated input", ()=>{
  rejected(packet().replace('"seq":10','"seq":10,"s\\u0065q":11'),"duplicate_key");
  rejected("[".repeat(LIMITS.depth+1)+"0"+"]".repeat(LIMITS.depth+1),"depth");
  rejected(new Uint8Array(LIMITS.bytes+1),"oversize");
  rejected(packet().slice(0,-1),"invalid_json");
});
test("total task cap fails whole observation even with individually valid quest rows", ()=>{
  const quests=Array.from({length:100},(_,i)=>quest("DA_Quest_TLC_TEST_"+i,"InProgress",
    Array.from({length:256},(_,j)=>({index:j,value:1}))));
  rejected(packet({quests}),"schema");
});

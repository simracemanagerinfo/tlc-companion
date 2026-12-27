import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../store.mjs';
import {autoTarget,rememberSave} from '../autoImport.mjs';
import {demoSnapshot} from '../demo.mjs';
const a='/synthetic/a.sav',b='/synthetic/b.sav';
test('first auto import chooses new timeline, repeat same slot or same latest bytes reuses it',()=>{
 const db=new Store(':memory:');try{
  const snapshot=demoSnapshot();
  assert.equal(autoTarget(db,a,snapshot),null);
  const id=db.import(snapshot).worldId;rememberSave(db,a,id);
  assert.equal(autoTarget(db,a,snapshot),id);
  assert.equal(autoTarget(db,b,snapshot),id);
  assert.equal(db.import(snapshot,{worldId:id}).duplicate,true);
  assert.equal(db.worlds().length,1);
 }finally{db.close();}
});
test('different unbound file cannot silently merge worlds, exact bound slot uses chronology gate',()=>{
 const db=new Store(':memory:');try{
  const s=demoSnapshot();const id=db.import(s).worldId;rememberSave(db,a,id);
  const different={...s,contentHash:'b'.repeat(64),savedAt:'2026-01-01T00:00:00Z'};
  assert.equal(autoTarget(db,b,different),null);
  assert.equal(autoTarget(db,a,different),id);
  assert.equal(db.import(different,{worldId:id}).needsNewWorld,true);
  assert.equal(db.worlds().length,1);
 }finally{db.close();}
});
test('deleted worlds do not retain usable bindings',()=>{
 const db=new Store(':memory:');try{
  const s=demoSnapshot(),id=db.import(s).worldId;rememberSave(db,a,id);db.deleteWorld(id);
  assert.equal(autoTarget(db,a,s),null);assert.deepEqual(db.get('saveBindings',[]),[]);
  const next=db.import(s).worldId;rememberSave(db,b,next);
  assert.deepEqual(db.get('saveBindings',[]),[{file:b,worldId:next}]);
 }finally{db.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {writeSmokeMarker} from '../smokeMarker.mjs';
test('CI marker is generic, exclusive and cannot overwrite a result',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-smoke-marker-test-')),file=path.join(root,'result.json');
 try{
  writeSmokeMarker(file,'PASS','detail_rendered');
  const first=await readFile(file,'utf8');
  assert.deepEqual(JSON.parse(first),{status:'PASS',phase:'detail_rendered'});
  assert.throws(()=>writeSmokeMarker(file,'FAIL','entry'),{code:'EEXIST'});
  assert.equal(await readFile(file,'utf8'),first);
  assert.throws(()=>writeSmokeMarker('relative.json','PASS','detail_rendered'),/marker_invalid/);
  assert.throws(()=>writeSmokeMarker(path.join(root,'bad.txt'),'PASS','detail_rendered'),/marker_invalid/);
  assert.throws(()=>writeSmokeMarker(path.join(root,'bad.json'),'PASS','private-game-data'),/marker_invalid/);
 }finally{await rm(root,{recursive:true,force:true});}
});

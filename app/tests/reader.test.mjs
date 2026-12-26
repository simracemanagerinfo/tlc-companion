import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {readSave,discoverSaves,validateSavePath,stable} from '../reader.mjs';
test('reader transport via child process, original hash unchanged',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-reader-test-'));
 try{
   const file=path.join(root,'slot.sav'), script=path.join(root,'fake-reader.mjs');
   await writeFile(file,'synthetic bytes'); await writeFile(script,'console.log(JSON.stringify({synthetic:true}))');
   const hash=()=>readFile(file).then(b=>createHash('sha256').update(b).digest('hex'));
   const before=await hash();
   const r=await readSave(file,{command:process.execPath,initialArgs:[script],cwd:root});
   assert.deepEqual(r.snapshot,{synthetic:true});assert.equal(await hash(),before);
 } finally {await rm(root,{recursive:true,force:true});}
});
test('reader refuses Account.sav, reports failed child without private stderr',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-reader-test-'));
 try{
  const file=path.join(root,'slot.sav'),script=path.join(root,'fail-reader.mjs');
  await writeFile(file,'synthetic');await writeFile(script,"console.error('PRIVATE_PATH');process.exit(1)");
  assert.equal(validateSavePath(path.join(root,'ACCOUNT.SAV')),false);
  await assert.rejects(readSave(file,{command:process.execPath,initialArgs:[script],cwd:root}),{message:'reader_failed'});
 }finally{await rm(root,{recursive:true,force:true});}
});
test('stable check rejects a save being written',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-reader-test-'));
 try{
  const file=path.join(root,'slot.sav');await writeFile(file,'before');
  const writing=setTimeout(()=>void writeFile(file,'after-longer'),20);
  try{await assert.rejects(stable(file,100),{message:'unstable'});}finally{clearTimeout(writing);}
 }finally{await rm(root,{recursive:true,force:true});}
});
test('discovery ignores Account.sav and files outside explicit profile directory',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-reader-test-'));
 try{
  await mkdir(path.join(root,'synthetic-profile'));
  await writeFile(path.join(root,'synthetic-profile','slot.sav'),'data');
  await writeFile(path.join(root,'synthetic-profile','Account.sav'),'data');
  await writeFile(path.join(root,'outside.sav'),'data');
  assert.equal((await discoverSaves(root)).length,1);
 }finally{await rm(root,{recursive:true,force:true});}
});

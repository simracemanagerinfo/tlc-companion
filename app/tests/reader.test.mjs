import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,rm,utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {readSave,discoverSaves,latestSave,validateSavePath,stable,parserDiagnostic} from '../reader.mjs';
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
test('discovery includes root-level and profile files, excludes Account.sav',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-reader-test-'));
 try{
  await mkdir(path.join(root,'synthetic-profile'));
  await writeFile(path.join(root,'synthetic-profile','slot.sav'),'data');
  await writeFile(path.join(root,'synthetic-profile','Account.sav'),'data');
  await writeFile(path.join(root,'outside.sav'),'data');
  assert.equal((await discoverSaves(root)).length,2);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('latest real-layout root slot wins over older nested slot and newer Account.sav',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-discovery-'));
 try{
   const a=path.join(root,'profile_AutoSave_0.sav'),b=path.join(root,'folder','slot.sav'),account=path.join(root,'Account.sav');
   await mkdir(path.dirname(b));await writeFile(a,'new');await writeFile(b,'old');await writeFile(account,'account');await writeFile(path.join(root,'empty.sav'),'');
   await utimes(a,2000,2000);await utimes(b,1000,1000);await utimes(account,3000,3000);
   const found=await discoverSaves(root);assert.equal(found.length,2);assert.equal(latestSave(found).file,a);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('empty root and exact modification-time ambiguity have explicit outcomes',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'tlc-discovery-'));
 try{
   assert.throws(()=>latestSave([]),{message:'save_not_found'});
   const one=path.join(root,'one.sav'),two=path.join(root,'two.sav');
   await writeFile(one,'one');await writeFile(two,'two');
   await utimes(one,1000,1000);await utimes(two,1000,1000);
   const found=await discoverSaves(root);
   assert.throws(()=>latestSave(found),{message:'save_ambiguous'});
 }finally{await rm(root,{recursive:true,force:true});}
});
test('parser diagnostics map only defined errors, not private stderr',async()=>{
 assert.equal(parserDiagnostic('KRAKEN_DECODER_REQUIRED'),'decoder_missing');
 assert.equal(parserDiagnostic('UNSUPPORTED_SAVE_FORMAT'),'save_unsupported');
 assert.equal(parserDiagnostic('PRIVATE_PATH'),'reader_failed');
 const root=await mkdtemp(path.join(tmpdir(),'tlc-diagnostic-'));
 try{
   const file=path.join(root,'slot.sav'),script=path.join(root,'fail-reader.mjs');
   await writeFile(file,'synthetic');await writeFile(script,"console.error('TLC_ERROR:UNSUPPORTED_SAVE_FORMAT');process.exit(2)");
   await assert.rejects(readSave(file,{command:process.execPath,initialArgs:[script],cwd:root}),{message:'save_unsupported'});
 }finally{await rm(root,{recursive:true,force:true});}
});

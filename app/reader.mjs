import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export const validateSavePath = file => typeof file==='string' && /\.sav$/i.test(file) && !/^account\.sav$/i.test(path.basename(file));
export async function stable(file,wait=700){
  if(!validateSavePath(file)) throw new Error('invalid_save');
  const a=await fs.stat(file).catch(()=>{throw Error('save_unreadable');});
  if(!a.isFile() || !a.size || a.size>512*1024*1024) throw new Error('invalid_save');
  await delay(wait);
  const b=await fs.stat(file).catch(()=>{throw Error('save_unreadable');});
  if(a.size!==b.size||a.mtimeMs!==b.mtimeMs) throw new Error('unstable');
  return {size:b.size,mtimeMs:b.mtimeMs};
}
/** Reader child process: no shell, no stdout/stderr logging, strict size and timeout. */
export async function readSave(file,options) {
  const before=await stable(file);
  const args=[...options.initialArgs,'snapshot','--save',file];
  if(options.decoder) args.push('--decoder',options.decoder);
  const snapshot=await new Promise((resolve,reject)=>{
    const child=spawn(options.command,args,{cwd:options.cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let size=0,chunks=[],diagnostic='',settled=false;
    const finish=(error,value)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      error?reject(error):resolve(value);
    };
    const timer=setTimeout(()=>{child.kill();finish(new Error('reader_timeout'));},120000);
    child.on('error',()=>finish(new Error('reader_unavailable')));
    child.stdout.on('data',chunk=>{
      size+=chunk.length;
      if(size>24*1024*1024) {child.kill();finish(new Error('reader_invalid'));return;}
      chunks.push(chunk);
    });
    // Never retain or relay arbitrary stderr: only a bounded, known parser code is accepted.
    child.stderr.on('data',chunk=>{if(diagnostic.length<2048)diagnostic=(diagnostic+chunk.toString('utf8')).slice(0,2048);});
    child.on('close',code=>{
      if(code!==0) {
        const match=/^TLC_ERROR:([A-Z_]{1,64})\s*$/m.exec(diagnostic);
        const mapped=match?parserDiagnostic(match[1]):'reader_failed';
        finish(new Error(mapped));return;
      }
      try {finish(null,JSON.parse(Buffer.concat(chunks).toString('utf8')));}
      catch {finish(new Error('reader_invalid'));}
    });
  });
  const after=await fs.stat(file).catch(()=>{throw Error('save_unreadable');});
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs) throw new Error('unstable');
  return {snapshot,stamp:`${after.size}:${after.mtimeMs}`};
}
// Keep diagnostic labels generic and allowlisted; no raw paths or identifiers.
export function parserDiagnostic(code){
  if(code==='FILE_CHANGED_DURING_READ')return 'unstable';
  if(code==='SAVE_READ_FAILED')return 'save_unreadable';
  if(['KRAKEN_DECODER_REQUIRED','DECODER_UNAVAILABLE','DECODER_INVALID_PATH'].includes(code))return 'decoder_missing';
  if(['DECODER_FAILED','DECODER_TIMEOUT','DECODER_IO_FAILURE','DECODER_EXTRA_OUTPUT'].includes(code))return 'decoder_failed';
  if(['UNSUPPORTED_SAVE_FORMAT','UNSUPPORTED_GVAS_HEADER','UNSUPPORTED_ROOT_SERIALIZATION','UNSUPPORTED_PROPERTY_ENCODING','UNSUPPORTED_PROPERTY_FLAGS','UNSUPPORTED_ENGINE_VERSION','UNSUPPORTED_CHUNK_PROFILE','UNSUPPORTED_CUSTOM_VERSION_FORMAT'].includes(code))return 'save_unsupported';
  if(['ACCOUNT_SAVE_NOT_SUPPORTED','NOT_TLC_GAME_SAVE','UNSUPPORTED_FILE_MAGIC'].includes(code))return 'invalid_save';
  return 'reader_failed';
}
/** Search only the known SaveGames root and bounded real subdirectories.
 * Actual supplied archives contain Steam-prefixed .sav files at root level. */
export async function discoverSaves(base){
  const found=[]; const queue=[{dir:base,depth:0}];let profile=0,visited=0,failed=false;
  while(queue.length && visited<512){
    const {dir,depth}=queue.shift();visited++;
    let list;
    try{list=await fs.readdir(dir,{withFileTypes:true});}
    catch(e){if(depth===0&&e.code==='ENOENT')return [];failed=true;continue;}
    const files=[];
    for(const f of list){
      if(f.isSymbolicLink())continue;
      const file=path.join(dir,f.name);
      if(f.isDirectory()&&depth<3&&queue.length+visited<512){queue.push({dir:file,depth:depth+1});continue;}
      if(!f.isFile()||!validateSavePath(file))continue;
      try{const st=await fs.lstat(file);if(st.isFile()&&st.size>0&&st.size<=512*1024*1024)files.push({file,mtimeMs:st.mtimeMs,size:st.size});}
      catch{failed=true;}
    }
    if(files.length){
      profile++;
      files.sort((a,b)=>b.mtimeMs-a.mtimeMs||a.file.localeCompare(b.file));
      found.push(...files.map((f,slot)=>({...f,profile,slot:slot+1})));
    }
  }
  if(!found.length&&failed)throw Error('save_discovery_failed');
  return found.sort((a,b)=>b.mtimeMs-a.mtimeMs||a.file.localeCompare(b.file)).slice(0,200);
}
export function latestSave(found){
  if(!found.length)throw Error('save_not_found');
  if(found.length>1&&found[0].mtimeMs===found[1].mtimeMs)throw Error('save_ambiguous');
  return found[0];
}

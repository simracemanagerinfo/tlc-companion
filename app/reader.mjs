import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export const validateSavePath = file => typeof file==='string' && /\.sav$/i.test(file) && !/^account\.sav$/i.test(path.basename(file));
export async function stable(file,wait=700){
  if(!validateSavePath(file)) throw new Error('invalid_save');
  const a=await fs.stat(file);
  if(!a.isFile() || !a.size || a.size>512*1024*1024) throw new Error('invalid_save');
  await delay(wait);
  const b=await fs.stat(file);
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
    let size=0,chunks=[],settled=false;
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
    child.stderr.resume(); // parser may emit private IDs/paths; never retain or log
    child.on('close',code=>{
      if(code!==0) {finish(new Error('reader_failed'));return;}
      try {finish(null,JSON.parse(Buffer.concat(chunks).toString('utf8')));}
      catch {finish(new Error('reader_invalid'));}
    });
  });
  const after=await fs.stat(file);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs) throw new Error('unstable');
  return {snapshot,stamp:`${after.size}:${after.mtimeMs}`};
}
export async function discoverSaves(base){
  const found=[]; let folders=[];
  try{folders=await fs.readdir(base,{withFileTypes:true});}catch{return found;}
  for(const [profile,folder] of folders.filter(f=>f.isDirectory()&&!f.isSymbolicLink()).entries()){
    const root=path.join(base,folder.name);
    let list=[];try{list=await fs.readdir(root,{withFileTypes:true});}catch{continue;}
    const files=[];
    for(const f of list) {
      const file=path.join(root,f.name);
      if(!f.isFile()||!validateSavePath(file))continue;
      try{const s=await fs.stat(file);if(s.size>0)files.push({file,mtimeMs:s.mtimeMs,size:s.size});}catch{continue;}
    }
    files.sort((a,b)=>b.mtimeMs-a.mtimeMs);
    found.push(...files.map((f,slot)=>({...f,profile:profile+1,slot:slot+1})));
  }
  return found.sort((a,b)=>b.mtimeMs-a.mtimeMs).slice(0,200);
}

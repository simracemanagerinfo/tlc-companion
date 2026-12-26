/** Manual, read-only Watchkeeper interoperability. Raw input never leaves the main process. */
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {LIMITS} from './dist-main/integration/eventAdapter.js';
import {parseWatchkeeperObservation} from './dist-main/integration/watchkeeperObservation.js';

export const WATCHKEEPER_MAX_BYTES=LIMITS.bytes;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export class WatchkeeperImportError extends Error {
  constructor(code){super(code);this.code=code;}
}
const fail=code=>{throw new WatchkeeperImportError(code);};
const allowedCodes=new Set(['wk_invalid_file','wk_too_large','wk_unstable','wk_invalid','wk_unavailable']);
const safeError=e=>e instanceof WatchkeeperImportError&&allowedCodes.has(e.code)?e.code:'wk_unavailable';
function validateStat(stat) {
  if(!stat.isFile()||stat.size<=0n)fail('wk_invalid_file');
  if(stat.size>BigInt(WATCHKEEPER_MAX_BYTES))fail('wk_too_large');
}
const sameStat=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
/**
 * No unbounded readFile: observe stable metadata, open existing file read-only,
 * read exactly the bounded size, detect growth, then recheck handle and path.
 */
export async function readStableWatchkeeper(file,{waitMs=700}={}){
  if(typeof file!=='string'||path.extname(file).toLowerCase()!=='.json')fail('wk_invalid_file');
  let handle;
  try{
    const observed=await fs.stat(file,{bigint:true});validateStat(observed);
    await sleep(waitMs);
    const settled=await fs.stat(file,{bigint:true});validateStat(settled);
    if(!sameStat(observed,settled))fail('wk_unstable');
    const flags=constants.O_RDONLY|(process.platform==='win32'?0:(constants.O_NONBLOCK??0));
    handle=await fs.open(file,flags);
    const before=await handle.stat({bigint:true});validateStat(before);
    if(!sameStat(settled,before))fail('wk_unstable');
    const data=Buffer.alloc(Number(before.size));let offset=0;
    while(offset<data.length){
      const read=await handle.read(data,offset,data.length-offset,offset);
      if(!read.bytesRead)fail('wk_unstable');
      offset+=read.bytesRead;
    }
    const extra=await handle.read(Buffer.alloc(1),0,1,offset);
    const after=await handle.stat({bigint:true}), current=await fs.stat(file,{bigint:true});
    if(extra.bytesRead||!sameStat(before,after)||!sameStat(before,current))fail('wk_unstable');
    return data;
  }catch(e){if(e instanceof WatchkeeperImportError)throw e;fail('wk_unavailable');}
  finally{if(handle)await handle.close().catch(()=>{});}
}
/** Deliberately allowlist aggregate fields. No raw status/ID/value/coordinate/source clock. */
export function summarizeWatchkeeper(input, importedAt=new Date()){
  let observation;
  try{observation=parseWatchkeeperObservation(input);}catch{fail('wk_invalid');}
  return Object.freeze({
    source:'watchkeeper-export',contract:'0.1.0-beta.12',verification:'unverified',
    importedAt:importedAt.toISOString(),
    questRecords:observation.quests===null?null:observation.quests.length,
    taskRecords:observation.quests===null?null:observation.quests.reduce((n,q)=>n+q.tasks.length,0),
    playerPositionPresent:observation.playerPosition!==null,
    shipPositionPresent:observation.shipPosition!==null,
    positionFrame:'unverified',gameBuildVerified:false,worldVerified:false
  });
}
export async function readWatchkeeperSummary(file,options={}){
  const bytes=await readStableWatchkeeper(file,options);
  return summarizeWatchkeeper(bytes);
}
/** Only the summary is retained in process memory; no DB, file persistence, merge or watcher. */
export class WatchkeeperMemory {
  #summary=null;
  #error=null;
  #busy=false;
  get busy(){return this.#busy;}
  view(){return {summary:this.#summary,error:this.#error,busy:this.#busy};}
  async importFile(file,options={}){
    if(this.#busy)return this.view();
    this.#busy=true;this.#error=null;
    try{this.#summary=await readWatchkeeperSummary(file,options);}
    catch(e){this.#error=safeError(e);}
    finally{this.#busy=false;}
    return this.view();
  }
  unavailable(){if(!this.#busy)this.#error='wk_unavailable';return this.view();}
  forget(){if(!this.#busy){this.#summary=null;this.#error=null;}return this.view();}
}

import {app,BrowserWindow,dialog,ipcMain,session} from 'electron';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {existsSync,mkdtempSync} from 'node:fs';
import {Store} from './store.mjs';
import {demoSnapshot} from './demo.mjs';
import {discoverSaves,readSave} from './reader.mjs';
import {WatchkeeperMemory} from './watchkeeperReader.mjs';
import {writeSmokeMarker} from './smokeMarker.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const smoke=process.argv.includes('--smoke');
const smokeIdx=process.argv.indexOf('--smoke-save');
const smokeFile=smokeIdx>=0?process.argv[smokeIdx+1]:null;
const wkSmokeIdx=process.argv.indexOf('--smoke-watchkeeper');
const wkSmokeFile=wkSmokeIdx>=0?process.argv[wkSmokeIdx+1]:null;
const smokeMode=smoke||smokeIdx>=0||wkSmokeIdx>=0;
const markerRequested=smoke||smokeIdx>=0;
let smokeStage='entry',smokeTimer=null,smokeEnded=false,smokeFirstIPC=false;
function smokeLog(stage){
  if(!smokeMode)return;
  smokeStage=stage;
  try{process.stdout.write('TLC_SMOKE '+stage+'\n');}catch{}
}
function smokeExit(code,reason){
  if(smokeEnded)return;
  smokeEnded=true;clearTimeout(smokeTimer);
  // Only an explicit smoke flag plus CI's opt-in path may create a result.
  // The marker is new, generic and fail-closed; a normal launch never writes it.
  if(markerRequested&&process.env.TLC_SMOKE_RESULT_PATH){
    try{writeSmokeMarker(process.env.TLC_SMOKE_RESULT_PATH,code?'FAIL':'PASS',smokeStage);}
    catch{code=1;reason='result_marker_failed';}
  }
  try{(code?process.stderr:process.stdout).write('TLC_SMOKE '+(code?'FAIL '+reason+' stage='+smokeStage:'PASS '+reason)+'\n');}catch{}
  // Normal app lifecycle is unchanged; force a nonzero exit if Electron's smoke shutdown hangs.
  const exitTimer=setTimeout(()=>{try{process.stderr.write('TLC_SMOKE FAIL shutdown_timeout\n');}catch{}process.exit(1);},3000);
  exitTimer.unref();
  app.exit(code);
}
if(smokeMode){
  app.disableHardwareAcceleration();
  process.on('uncaughtException',()=>smokeExit(1,'uncaught_exception'));
  process.on('unhandledRejection',()=>smokeExit(1,'unhandled_rejection'));
  smokeTimer=setTimeout(()=>smokeExit(1,'timeout_60s'),60000);
  smokeLog('entry');
  app.setPath('userData',mkdtempSync(path.join(os.tmpdir(),'tlc-smoke-')));
  smokeLog('test_path');
  if((smokeIdx>=0&&!smokeFile)||(wkSmokeIdx>=0&&!wkSmokeFile))smokeExit(1,'missing_fixture');
}
let db, demoDb, win, world=null, demo=false, selection=null, watch=null, stamp=null, timer=null, busy=false, latestError=null, decoder=null;
let settings={language:'it',spoilers:true};
let slots=new Map(),failedStamp=null,failedAttempts=0;
const watchkeeperMemory=new WatchkeeperMemory();
let wkSelecting=false;
const currentStore=()=>demo?demoDb:db;
const decoderName=process.platform==='win32'?'tlc-kraken-decoder.exe':'tlc-kraken-decoder';
const bundledDecoder=()=>[app.isPackaged?path.join(process.resourcesPath,decoderName):path.join(here,'resources',decoderName),...(app.isPackaged?[]:[path.resolve(here,'..','decoder','target','release',decoderName)])].find(p=>existsSync(p))??null;
const readerOptions=()=>({command:app.isPackaged?path.join(process.resourcesPath,'tlc-save-reader.exe'):(process.env.TLC_PYTHON||(process.platform==='win32'?'python':'python3')),
 initialArgs:app.isPackaged?[]:['-m','parser'],cwd:app.isPackaged?process.resourcesPath:path.resolve(here,'..'),decoder:decoder||bundledDecoder()});
function state() {
  const store=currentStore();
  return {settings,worlds:db.worlds(),world,demo,selection:!!selection,watch:!!watch,busy,decoder:!!decoder,decoderBundled:!!bundledDecoder(),error:latestError,
    view:store.view(world,settings),watchkeeper:{...watchkeeperMemory.view(),busy:wkSelecting||watchkeeperMemory.busy}};
}
const changed=()=>{if(win&&!win.isDestroyed())win.webContents.send('tlc:changed');};
const safeCode=e=>['invalid_save','unstable','reader_unavailable','reader_timeout','reader_failed','reader_invalid','invalid_snapshot','invalid_relation','duplicate_relation','evidence_required','unknown_world','watch_failed','stale_snapshot','mutation_busy'].includes(e?.message)?e.message:'unexpected';
function stopWatch(){clearInterval(timer);timer=null;watch=null;stamp=null;failedStamp=null;failedAttempts=0;}
function select(file){stopWatch();selection=file;latestError=null;return state();}
function startWatch(file,id,initialStamp) {
  stopWatch();watch={file,id};stamp=initialStamp;
  timer=setInterval(async ()=>{
    if(!watch||busy||demo||world!==watch.id)return;
    try {
      const s=await fs.stat(watch.file);
      const nextStamp=`${s.size}:${s.mtimeMs}`;
      if(nextStamp===stamp)return;
      if(nextStamp!==failedStamp){failedStamp=nextStamp;failedAttempts=0;}
      if(failedAttempts>=3){stopWatch();latestError='watch_failed';changed();return;}
      const result=await importCurrent({newWorld:false,watch:true,automatic:true});
      if(result?.needsNewWorld)stopWatch();else if(result?.error)failedAttempts++;else failedAttempts=0;
    }catch{latestError='reader_failed';changed();}
  },4000);
}
async function importCurrent({newWorld=false,watch:autoWatch=false,automatic=false}={}) {
  if(busy||!selection||demo)return state();
  busy=true;latestError=null;changed();
  const chosen=selection;
  try {
    let result=null, failure=null;
    for(let i=0;i<3;i++){
      try {result=await readSave(chosen,readerOptions());break;}
      catch(e){failure=e;if(e.message!=='unstable')throw e;}
    }
    if(!result)throw failure;
    const outcome=db.import(result.snapshot,{worldId:newWorld?null:world});
    if(outcome.needsNewWorld){latestError=outcome.reason;stopWatch();return {...state(),needsNewWorld:true};}
    world=outcome.worldId;
    db.set('activeWorld',world);
    if(autoWatch&&!automatic)startWatch(chosen,world,result.stamp);
    else if(automatic)stamp=result.stamp;
    else stopWatch();
    return state();
  } catch(e) {latestError=safeCode(e);return state();}
  finally{busy=false;changed();}
}
function assertEditable(ref){
  if(busy)throw new Error('mutation_busy');
  currentStore().assertProjection(world,ref);
}
function register() {
  const handle=(name,fn)=>ipcMain.handle('tlc:'+name,async (event,...args)=>{
    if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw new Error('forbidden');
    try{return await fn(...args);}catch(e){latestError=safeCode(e);changed();return state();}
  });
  handle('state',()=>{if(smokeMode&&!smokeFirstIPC){smokeFirstIPC=true;smokeLog('ipc_state');}return state();});
  handle('settings',v=>{settings={language:v?.language==='en'?'en':'it',spoilers:v?.spoilers!==false};db.set('settings',settings);return state();});
  handle('world',id=>{if(!busy&&db.worlds().some(w=>w.id===id)){demo=false;world=id;stopWatch();selection=null;latestError=null;db.set('activeWorld',world);}return state();});
  handle('pick',async()=>{if(busy)return state();const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'TLC Save',extensions:['sav']}]});if(!r.canceled){if(demo){demo=false;world=db.get('activeWorld',null);}return select(r.filePaths[0]);}return state();});
  handle('discover',async()=>{
    slots.clear();const base=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'Voyage','Saved','SaveGames');
    const found=await discoverSaves(base);
    return found.map(({file,...metadata})=>{const id=randomUUID();slots.set(id,file);return {id,...metadata};});
  });
  handle('choose',id=>{if(!busy&&slots.has(id)){if(demo){demo=false;world=db.get('activeWorld',null);}return select(slots.get(id));}return state();});
  handle('import',v=>importCurrent({newWorld:v?.newWorld===true,watch:v?.watch===true}));
  handle('refresh',()=>importCurrent({newWorld:false,watch:!!watch,automatic:!!watch}));
  handle('watch-stop',()=>{stopWatch();return state();});
  handle('demo',()=>{
    if(busy)return state();stopWatch();selection=null;latestError=null;demo=true;
    const existing=demoDb.worlds()[0];world=existing?.id??demoDb.import(demoSnapshot()).worldId;
    if(!existing){demoDb.annotate(world,{poiKey:'0',questKey:'0',role:'action',evidence:'Synthetic observation'});demoDb.annotate(world,{poiKey:'0',questKey:'1',role:'action',evidence:'Synthetic observation'});demoDb.annotate(world,{poiKey:'1',questKey:'2',role:'activation',evidence:'Synthetic observation'});}
    return state();
  });
  handle('rename',(key,label,ref)=>{assertEditable(ref);currentStore().rename(world,key,label);latestError=null;return state();});
  handle('annotate',v=>{assertEditable(v);currentStore().annotate(world,v);latestError=null;return state();});
  handle('remove',(id,ref)=>{assertEditable(ref);if(!currentStore().remove(world,String(id)))throw new Error('invalid_relation');latestError=null;return state();});
  handle('undo',(id,ref)=>{assertEditable(ref);if(!currentStore().undoRemove(world,String(id)))throw new Error('invalid_relation');latestError=null;return state();});
  handle('amend',(id,v)=>{assertEditable(v);currentStore().amend(world,String(id),v);latestError=null;return state();});
  handle('decoder',async()=>{
    if(busy)return state();const r=await dialog.showOpenDialog(win,{properties:['openFile'],title:'Select trusted decoder',filters:[{name:'Decoder',extensions:['exe']},{name:'All files',extensions:['*']}]});
    if(!r.canceled){decoder=r.filePaths[0];db.set('decoder',decoder);}return state();
  });
  handle('decoder-clear',()=>{if(!busy){decoder=null;db.set('decoder',null);}return state();});
  handle('watchkeeper-pick',async()=>{
    if(wkSelecting||watchkeeperMemory.busy)return state();
    wkSelecting=true;changed();
    try{
      const r=await dialog.showOpenDialog(win,{properties:['openFile'],
        title:settings.language==='it'?'Importa osservazione Watchkeeper (JSON locale)':'Import Watchkeeper observation (local JSON)',
        filters:[{name:'JSON',extensions:['json']}]});
      if(!r.canceled&&r.filePaths.length===1)await watchkeeperMemory.importFile(r.filePaths[0]);
    }catch{watchkeeperMemory.unavailable();}
    finally{wkSelecting=false;changed();}
    return state();
  });
  handle('watchkeeper-forget',()=>{if(!wkSelecting&&!watchkeeperMemory.busy)watchkeeperMemory.forget();return state();});
  handle('delete-world',async()=>{
    if(!world||busy||demo)return state();const r=await dialog.showMessageBox(win,{type:'warning',buttons:settings.language==='it'?['Annulla','Cancella dati locali']:['Cancel','Delete local data'],defaultId:0,cancelId:0,
      message:settings.language==='it'?'Eliminare solo i dati della partita in TLC Companion?':'Delete only the local TLC Companion world data?'});
    if(r.response===1){stopWatch();db.deleteWorld(world);world=null;db.set('activeWorld',null);selection=null;}return state();
  });
}
// Electron evaluates the ES module before application readiness. A top-level
// await of app.whenReady() can deadlock the main entry module before the ready
// event. Register the continuation synchronously; do not await it at module scope.
smokeLog('waiting_ready');
app.whenReady().then(async()=>{
smokeLog('ready');
db=new Store(path.join(app.getPath('userData'),'companion.sqlite'));demoDb=new Store(':memory:');
smokeLog('database');
settings=db.get('settings',settings);world=db.get('activeWorld',null);decoder=db.get('decoder',null);
session.defaultSession.setPermissionRequestHandler((_wc,_perm,callback)=>callback(false));
session.defaultSession.setPermissionCheckHandler(()=>false);
session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_details,callback)=>callback({cancel:true}));
win=new BrowserWindow({width:1420,height:900,minWidth:1000,minHeight:680,show:!smokeMode,backgroundColor:'#101720',
  webPreferences:{preload:path.join(here,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:!smokeMode}});
smokeLog('window');
if(smokeMode){win.webContents.on('render-process-gone',()=>smokeExit(1,'renderer_gone'));win.webContents.on('did-fail-load',(_e,code,_description,_url,isMainFrame)=>{if(isMainFrame&&code!==-3)smokeExit(1,'load_failed');});}
win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
win.webContents.on('will-navigate',e=>e.preventDefault());
register();
smokeLog('registered');
await win.loadFile(path.join(here,'dist','index.html'));
smokeLog('loaded');
if(smokeMode){
 try {
   // Actual renderer lifecycle and IPC, no screenshots/data logs. Synthetic demo separate from real save smoke.
   if(smokeFile){select(path.resolve(smokeFile));const r=await importCurrent({newWorld:true});
     if(!r.view.snapshot||r.error||r.view.totals.locations<1||r.view.totals.quests<1)throw new Error('parser_import_failed');
     changed();smokeLog('parser_imported');
   }else{
     let ready=false;
     for(let i=0;i<50;i++){
       ready=await win.webContents.executeJavaScript('Boolean(document.querySelector("[data-testid=demo]"))');
       if(ready)break;await new Promise(r=>setTimeout(r,200));
     }
     if(!ready)throw new Error('renderer_not_ready');
     await win.webContents.executeJavaScript('document.querySelector("[data-testid=demo]").click()');
     smokeLog('demo_clicked');
   }
   let rendered=false;
   for(let i=0;i<50;i++){
     rendered=await win.webContents.executeJavaScript('Boolean(document.querySelector("[data-testid=poi-row]"))');
     if(rendered)break;await new Promise(r=>setTimeout(r,200));
   }
   if(!rendered) throw new Error('renderer_projection_missing');
   smokeLog('rows_rendered');
   const title=await win.webContents.executeJavaScript(`(()=>{const row=[...document.querySelectorAll('[data-testid=poi-row]')].at(-1);const name=row?.querySelector('.poi-name')?.textContent?.replace('◉ ','').trim();row?.click();return name??'';})()`);
   if(!title)throw new Error('detail_missing');
   let hasDetails=false;
   for(let i=0;i<50;i++){
     hasDetails=await win.webContents.executeJavaScript(`(()=>{const row=[...document.querySelectorAll('[data-testid=poi-row]')].at(-1);return row?.getAttribute('aria-pressed')==='true'&&document.querySelector('[data-testid=poi-selected-title]')?.textContent===${JSON.stringify(title)};})()`);
     if(hasDetails)break;await new Promise(r=>setTimeout(r,200));
   }
   if(!hasDetails)throw new Error('detail_missing');
   smokeLog('detail_rendered');
   if(wkSmokeFile){
     // CI-only synthetic fixture. Same bounded file reader and in-memory model as
     // the manual chooser; no mod process, DB merge, or external access.
     const previous=JSON.stringify(currentStore().view(world,settings));
     const observation=await watchkeeperMemory.importFile(path.resolve(wkSmokeFile));
     if(observation.error||!observation.summary||observation.summary.questRecords===null||observation.summary.taskRecords===null||
        JSON.stringify(currentStore().view(world,settings))!==previous)throw new Error('watchkeeper_import_failed');
     changed();await win.webContents.executeJavaScript('document.querySelector("[data-testid=settings]").click()');
     let shown=false;
     for(let i=0;i<50;i++){
       shown=await win.webContents.executeJavaScript('Boolean(document.querySelector("[data-testid=watchkeeper-summary]"))');
       if(shown)break;await new Promise(r=>setTimeout(r,200));
     }
     if(!shown)throw new Error('watchkeeper_not_rendered');
     await win.webContents.executeJavaScript('document.querySelector("[data-testid=watchkeeper-forget]").click()');
     let forgotten=false;
     for(let i=0;i<50;i++){
       forgotten=watchkeeperMemory.view().summary===null&&await win.webContents.executeJavaScript('!document.querySelector("[data-testid=watchkeeper-summary]")');
       if(forgotten)break;await new Promise(r=>setTimeout(r,200));
     }
     if(!forgotten||JSON.stringify(currentStore().view(world,settings))!==previous)throw new Error('watchkeeper_forget_failed');
     smokeLog('watchkeeper_rendered_and_forgotten');
   }
   smokeExit(0,smokeFile?'synthetic_file_imported_and_rendered':'synthetic_demo_rendered');
 }catch(e){smokeExit(1,['parser_import_failed','renderer_not_ready','renderer_projection_missing','detail_missing','watchkeeper_import_failed','watchkeeper_not_rendered','watchkeeper_forget_failed'].includes(e?.message)?e.message:'smoke_failed');}
}
}).catch(()=>{
  if(smokeMode){smokeExit(1,'startup_failed');return;}
  // Keep the original error and paths out of the visible diagnostic, and never
  // reset or delete user data as a startup recovery step.
  dialog.showErrorBox('TLC Companion','Impossibile avviare TLC Companion / Unable to start TLC Companion. I dati locali sono conservati / Local data is preserved.');
  app.exit(1);
});
app.on('window-all-closed',()=>{stopWatch();db?.close();demoDb?.close();app.quit();});

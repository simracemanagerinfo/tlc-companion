import {app,BrowserWindow,dialog,ipcMain,session} from 'electron';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {existsSync,mkdtempSync} from 'node:fs';
import {PlannerStore} from './plannerStore.mjs';
import {Store} from './store.mjs';
import {demoSnapshot} from './demo.mjs';
import {discoverSaves,latestSave,readSave} from './reader.mjs';
import {autoTarget,rememberSave} from './autoImport.mjs';
import {chronology,normalizeSnapshot} from './core.mjs';
import {WatchkeeperMemory} from './watchkeeperReader.mjs';
import {writeSmokeMarker} from './smokeMarker.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const smoke=process.argv.includes('--smoke');
const smokeIdx=process.argv.indexOf('--smoke-save');
const smokeFile=smokeIdx>=0?process.argv[smokeIdx+1]:null;
const wkSmokeIdx=process.argv.indexOf('--smoke-watchkeeper');
const wkSmokeFile=wkSmokeIdx>=0?process.argv[wkSmokeIdx+1]:null;
const plannerSmoke=process.argv.includes('--smoke-planner');
const autoSmoke=process.argv.includes('--smoke-auto');
const smokeMode=smoke||smokeIdx>=0||wkSmokeIdx>=0||plannerSmoke||autoSmoke;
const markerRequested=smoke||smokeIdx>=0||plannerSmoke||autoSmoke;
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
let db, demoDb, plannerDb, win, world=null, demo=false, selection=null, watch=null, stamp=null, timer=null, busy=false, latestError=null, decoder=null;
let settings={language:'it',spoilers:true,autoLoad:true};
let selectionPending=false,importNotice=null;
const saveBase=()=>{const local=autoSmoke?process.env.TLC_SMOKE_AUTO_LOCALAPPDATA:(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'));return local?path.join(local,'Voyage','Saved','SaveGames'):null;};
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
  return {settings,worlds:db.worlds(),world,demo,selection:!!selection,selectionPending,importNotice,watch:!!watch,busy,decoder:!!decoder,decoderBundled:!!bundledDecoder(),error:latestError,
    view:store.view(world,settings),watchkeeper:{...watchkeeperMemory.view(),busy:wkSelecting||watchkeeperMemory.busy}};
}
const changed=()=>{if(win&&!win.isDestroyed())win.webContents.send('tlc:changed');};
const safeCode=e=>['invalid_save','unstable','reader_unavailable','reader_timeout','reader_failed','reader_invalid','invalid_snapshot','invalid_relation','duplicate_relation','evidence_required','unknown_world','watch_failed','stale_snapshot','mutation_busy','save_not_found','save_ambiguous','save_discovery_failed','save_unreadable','decoder_missing','decoder_failed','save_unsupported'].includes(e?.message)?e.message:'unexpected';
function stopWatch(){clearInterval(timer);timer=null;watch=null;stamp=null;failedStamp=null;failedAttempts=0;}
function select(file){stopWatch();selection=file;selectionPending=true;importNotice=null;latestError=null;return state();}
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
async function importCurrent({newWorld=false,watch:autoWatch=false,automatic=false,autoLoad=false}={}) {
  if(busy||!selection||demo)return state();
  busy=true;latestError=null;importNotice=null;changed();
  const chosen=selection;let needsNewWorld=false;
  try {
    let result=null, failure=null;
    for(let i=0;i<3;i++){
      try {result=await readSave(chosen,readerOptions());break;}
      catch(e){failure=e;if(e.message!=='unstable')throw e;}
    }
    if(!result)throw failure;
    const target=autoLoad?autoTarget(db,chosen,result.snapshot):newWorld?null:world;
    // A replay of an old identical snapshot is still a rollback on a bound slot.
    const previous=target?db.latest(target):null;
    const incoming=normalizeSnapshot(result.snapshot);
    const cmp=(autoLoad||automatic)&&previous&&incoming.contentHash!==previous.contentHash?chronology(previous,incoming):null;
    const outcome=cmp&&!cmp.safe?{needsNewWorld:true,reason:cmp.reason}:db.import(result.snapshot,{worldId:target});
    if(outcome.needsNewWorld){latestError=outcome.reason;selectionPending=true;needsNewWorld=true;stopWatch();}
    else{
      world=outcome.worldId;db.set('activeWorld',world);rememberSave(db,chosen,world);
      selectionPending=false;importNotice=autoLoad?'auto_loaded':'save_loaded';
      if(autoWatch&&!automatic)startWatch(chosen,world,result.stamp);
      else if(automatic)stamp=result.stamp;
      else stopWatch();
    }
  } catch(e) {latestError=safeCode(e);if(!automatic)selectionPending=true;}
  finally{busy=false;changed();}
  return {...state(),needsNewWorld};
}
async function autoImportLatest(){
  if(busy)return state();
  busy=true;latestError=null;importNotice=null;changed();
  let selected=null;
  try{
    const base=saveBase();if(!base)throw Error('save_not_found');
    selected=latestSave(await discoverSaves(base));
  }catch(e){latestError=safeCode(e);}
  finally{busy=false;changed();}
  if(!selected)return state();
  if(demo){demo=false;world=db.get('activeWorld',null);}
  select(selected.file);
  return importCurrent({autoLoad:true,watch:true});
}
async function selectAndMaybeImport(file){
  select(file);
  if(!world)return importCurrent({newWorld:true,watch:true});
  // Known file path is already explicitly bound; another file requires a clear choice.
  const bindings=db.get('saveBindings',[]);
  if(Array.isArray(bindings)&&bindings.some(b=>b?.file===file&&db.worlds().some(w=>w.id===b.worldId)))return importCurrent({autoLoad:true,watch:true});
  return state();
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
  const plannerHandle=(name,fn)=>ipcMain.handle('tlc:'+name,async(event,...args)=>{
    if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('forbidden');
    try{if(!plannerDb)throw Error('planner_storage_failed');return {ok:true,value:await fn(...args)};}catch(e){return {ok:false,error:['planner_limit','planner_invalid_document'].includes(e?.message)?e.message:'planner_storage_failed'};}
  });
  plannerHandle('planner-list',()=>plannerDb.list());
  plannerHandle('planner-save',project=>plannerDb.save(project));
  plannerHandle('planner-delete',id=>plannerDb.delete(id));
  handle('state',()=>{if(smokeMode&&!smokeFirstIPC){smokeFirstIPC=true;smokeLog('ipc_state');}return state();});
  handle('settings',v=>{settings={language:v?.language==='en'?'en':'it',spoilers:v?.spoilers!==false,autoLoad:v?.autoLoad!==false};db.set('settings',settings);return state();});
  handle('world',id=>{if(!busy&&db.worlds().some(w=>w.id===id)){demo=false;world=id;stopWatch();selection=null;selectionPending=false;importNotice=null;latestError=null;db.set('activeWorld',world);}return state();});
  handle('pick',async()=>{if(busy)return state();const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'TLC Save',extensions:['sav']}]});if(!r.canceled){if(demo){demo=false;world=db.get('activeWorld',null);}return selectAndMaybeImport(r.filePaths[0]);}return state();});
  handle('discover',async()=>{
    slots.clear();const base=saveBase();
    let found;try{found=await discoverSaves(base);}catch(e){latestError=safeCode(e);changed();return [];}
    return found.map(({file,...metadata})=>{const id=randomUUID();slots.set(id,file);return {id,...metadata};});
  });
  handle('choose',id=>{if(!busy&&slots.has(id)){if(demo){demo=false;world=db.get('activeWorld',null);}return selectAndMaybeImport(slots.get(id));}return state();});
  handle('auto-import',()=>autoImportLatest());
  handle('import',v=>importCurrent({newWorld:v?.newWorld===true,watch:v?.watch===true}));
  handle('refresh',()=>importCurrent({newWorld:false,watch:!!watch,automatic:!!watch}));
  handle('watch-stop',()=>{stopWatch();return state();});
  handle('demo',()=>{
    if(busy)return state();stopWatch();selection=null;selectionPending=false;importNotice=null;latestError=null;demo=true;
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
    if(r.response===1){stopWatch();db.deleteWorld(world);world=null;db.set('activeWorld',null);selection=null;selectionPending=false;importNotice=null;}return state();
  });
}
async function smokePlanner(){
  // Synthetic values, not game constants. All interactions target actual controls.
  const before=JSON.stringify(currentStore().view(world,settings));
  const js=code=>win.webContents.executeJavaScript(code);
  const wait=async(code)=>{for(let i=0;i<50;i++){if(await js(code))return;await new Promise(r=>setTimeout(r,150));}throw Error('planner_smoke_failed');};
  const click=async selector=>{await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return !!e&&!e.disabled})()`);await js(`document.querySelector(${JSON.stringify(selector)}).click()`);};
  const input=async(selector,value)=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});const prototype=e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);};
  await click('[data-testid=planner-tab]');
  await click('[data-testid=planner-add]'); // consumer
  await input('[data-testid=planner-param-activeKW]',5);
  await input('[data-testid=planner-quantity]',2);
  await input('[data-testid=planner-catalog]','source');
  await click('[data-testid=planner-add]');
  await input('[data-testid=planner-resource]','electricity');
  await input('[data-testid=planner-param-ratePerHour]',8);
  // Accessible property port buttons use the same checked connection action as SVG.
  await click('[data-testid=planner-property-port-resource]');
  await js(`document.querySelector('[data-testid=planner-port-power-in]').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await wait(`(()=>{const e=document.querySelector('[data-testid=planner-network]');return !!e&&e.dataset.balance==='-2'&&e.dataset.consumption==='10'&&document.querySelectorAll('[data-testid=planner-network]').length===1;})()`);
  await click('[data-testid=planner-save]');
  await wait(`(()=>{const e=document.querySelector('[data-testid=planner-save-status]');return !!e&&e.dataset.saved==='true';})()`);
  const reopened=new PlannerStore(path.join(app.getPath('userData'),'planner.sqlite'));
  try{const p=reopened.list()[0];if(!p||p.nodes.length!==2||p.connections.length!==1||p.nodes[0].quantity!==2||p.nodes[0].params.activeKW!==5||p.nodes[0].params.health!==null||p.nodes[1].params.ratePerHour!==8)throw Error('planner_smoke_failed');}finally{reopened.close();}
  await win.loadFile(path.join(here,'dist','index.html'));
  await click('[data-testid=planner-tab]');
  await wait(`(()=>{const e=document.querySelector('[data-testid=planner-network]');return !!e&&e.dataset.balance==='-2'&&e.dataset.consumption==='10'&&document.querySelectorAll('[data-testid=planner-node]').length===2;})()`);
  if(JSON.stringify(currentStore().view(world,settings))!==before)throw Error('planner_smoke_failed');
  // Optional synthetic-only screenshot; no existing file may be replaced.
  if(!smokeFile&&!wkSmokeFile&&!smoke&&process.env.TLC_PLANNER_SCREENSHOT_PATH){
    const imagePath=process.env.TLC_PLANNER_SCREENSHOT_PATH;
    if(!path.isAbsolute(imagePath)||path.extname(imagePath).toLowerCase()!=='.png')throw Error('planner_smoke_failed');
    const image=await win.webContents.capturePage();
    await fs.writeFile(imagePath,image.toPNG(),{flag:'wx'});
  }
  smokeLog('planner_rendered_persisted');
}
// Electron evaluates the ES module before application readiness. A top-level
// await of app.whenReady() can deadlock the main entry module before the ready
// event. Register the continuation synchronously; do not await it at module scope.
smokeLog('waiting_ready');
app.whenReady().then(async()=>{
smokeLog('ready');
db=new Store(path.join(app.getPath('userData'),'companion.sqlite'));demoDb=new Store(':memory:');
// An unavailable planner database may not block the independent mission P0 path.
try{plannerDb=new PlannerStore(path.join(app.getPath('userData'),'planner.sqlite'));}catch{plannerDb=null;}
smokeLog('database');
settings={...settings,...db.get('settings',{})};world=db.get('activeWorld',null);decoder=db.get('decoder',null);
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
const startupImport=((!smokeMode&&settings.autoLoad)||autoSmoke)?autoImportLatest():null;
if(smokeMode){
 try {
   // Actual renderer lifecycle and IPC. Standalone planner does not load a save or demo.
   if(smoke||smokeFile||wkSmokeFile||autoSmoke){
   if(autoSmoke){
     const first=await startupImport;
     if(first.error||!first.watch||first.selectionPending||first.view.totals.locations!==2||first.view.totals.quests!==2||first.importNotice!=='auto_loaded'||first.worlds.length!==1)throw Error('auto_import_failed');
     const second=await autoImportLatest();
     if(second.error||!second.watch||second.world!==first.world||second.view.revision!==first.view.revision||second.worlds.length!==1)throw Error('auto_import_failed');
     smokeLog('auto_imported');
   }else if(smokeFile){select(path.resolve(smokeFile));const r=await importCurrent({newWorld:true});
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
   if(autoSmoke){
     let notice=false;for(let i=0;i<50;i++){notice=await win.webContents.executeJavaScript('Boolean(document.querySelector("[data-testid=import-notice]"))');if(notice)break;await new Promise(r=>setTimeout(r,150));}
     if(!notice)throw Error('auto_import_failed');
   }
   smokeLog('rows_rendered');
   const title=await win.webContents.executeJavaScript(`(()=>{const row=[...document.querySelectorAll('[data-testid=poi-row]')].at(-1);const name=row?.querySelector('.poi-name')?.textContent?.replace('◉ ','').trim();row?.click();return name??'';})()`);
   if(!title)throw new Error('detail_missing');
   let hasDetails=false;
   for(let i=0;i<50;i++){
     hasDetails=await win.webContents.executeJavaScript(`(()=>{const row=[...document.querySelectorAll('[data-testid=poi-row]')].at(-1);return row?.getAttribute('aria-pressed')==='true'&&document.querySelector('[data-testid=poi-selected-title]')?.textContent===${JSON.stringify(title)};})()`);
     if(hasDetails)break;await new Promise(r=>setTimeout(r,200));
   }
   if(!hasDetails)throw new Error('detail_missing');
   smokeLog(autoSmoke?'auto_import_rendered':'detail_rendered');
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
   }
   if(plannerSmoke)await smokePlanner();
   smokeExit(0,plannerSmoke?'planner_rendered_persisted':(smokeFile||autoSmoke)?'synthetic_file_imported_and_rendered':'synthetic_demo_rendered');
 }catch(e){smokeExit(1,['auto_import_failed','parser_import_failed','renderer_not_ready','renderer_projection_missing','detail_missing','watchkeeper_import_failed','watchkeeper_not_rendered','watchkeeper_forget_failed','planner_smoke_failed'].includes(e?.message)?e.message:'smoke_failed');}
}
}).catch(()=>{
  if(smokeMode){smokeExit(1,'startup_failed');return;}
  // Keep the original error and paths out of the visible diagnostic, and never
  // reset or delete user data as a startup recovery step.
  dialog.showErrorBox('TLC Companion','Impossibile avviare TLC Companion / Unable to start TLC Companion. I dati locali sono conservati / Local data is preserved.');
  app.exit(1);
});
app.on('window-all-closed',()=>{stopWatch();db?.close();demoDb?.close();plannerDb?.close();app.quit();});

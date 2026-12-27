import React,{useEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {Planner,PlannerBoundary} from './planner';
import type {PlannerApi} from './plannerTypes';
type Lang='it'|'en';
type Role='activation'|'action'|'turnIn'|'observation';
type Status='completed'|'inProgress'|'unknown';
type Settings={language:Lang;spoilers:boolean;autoLoad:boolean};
type Relation={relationId:string;questKey:string;label:string;role:Role;status:Status;source:'manual'|'verified';evidence:string|null;buildMatch:boolean;taskSpecific:boolean;taskKey:string|null;taskLabel:string|null;rawValue:number|null;taskAvailable:boolean};
type POI={key:string;label:string;coordinate:{x:number;y:number}|null;entries:Relation[];known:number;done:number;open:number;unknown:number;coverage:'verified'|'partial';percentage:number|null};
type TaskObservation={key:string;label:string;rawValue:number;status:'unknown'};
type Quest={key:string;label:string;status:Status;taskCount:number;tasks:TaskObservation[]};
type View={revision:number|null;snapshot:{gameBuild:string;formatVersion:number;savedAt:string|null;source:string;warnings:number}|null;locations:POI[];quests:Quest[];globalQuests:Quest[];
 totals:{locations:number;quests:number;complete:number;open:number;unknown:number;items:number;scans:number};comparison:{activated?:number;completed?:number;newLocations?:number;reason?:string}|null};
type WatchkeeperSummary={source:'watchkeeper-export';contract:'0.1.0-beta.12';verification:'unverified';importedAt:string;questRecords:number|null;taskRecords:number|null;playerPositionPresent:boolean;shipPositionPresent:boolean;positionFrame:'unverified';gameBuildVerified:false;worldVerified:false};
type WatchkeeperState={summary:WatchkeeperSummary|null;error:string|null;busy:boolean};
type State={watchkeeper:WatchkeeperState;settings:Settings;worlds:{id:string;label:string}[];world:string|null;demo:boolean;selection:boolean;selectionPending:boolean;importNotice:'auto_loaded'|'save_loaded'|null;watch:boolean;busy:boolean;decoder:boolean;decoderBundled:boolean;error:string|null;view:View;needsNewWorld?:boolean};
type Slot={id:string;profile:number;slot:number;mtimeMs:number;size:number};
type ProjectionRef={worldId:string|null;revision:number|null};
type Draft=ProjectionRef&{poiKey:string;questKey:string;taskKey:string|null;role:Role;evidence:string};
type Api=PlannerApi&{state:()=>Promise<State>;setSettings:(v:Settings)=>Promise<State>;selectWorld:(id:string)=>Promise<State>;pickSave:()=>Promise<State>;
 autoImport:()=>Promise<State>;discover:()=>Promise<Slot[]>;chooseSave:(id:string)=>Promise<State>;importSave:(v:{newWorld:boolean;watch:boolean})=>Promise<State>;demo:()=>Promise<State>;
 annotate:(v:Draft)=>Promise<State>;rename:(key:string,label:string,ref:ProjectionRef)=>Promise<State>;remove:(id:string,ref:ProjectionRef)=>Promise<State>;undo:(id:string,ref:ProjectionRef)=>Promise<State>;amend:(id:string,v:Draft)=>Promise<State>;
 selectDecoder:()=>Promise<State>;clearDecoder:()=>Promise<State>;pickWatchkeeper:()=>Promise<State>;forgetWatchkeeper:()=>Promise<State>;stopWatch:()=>Promise<State>;deleteWorld:()=>Promise<State>;refresh:()=>Promise<State>;onChanged:(fn:()=>void)=>()=>void};
declare global {interface Window{tlc:Api;}}
const labels={
 it:{
  title:'TLC Companion',sub:'Esplorazione consapevole · senza spoiler',offline:'Offline',safe:'Senza spoiler',raw:'ID visibili',settings:'Impostazioni',
  open:'Apri salvataggio',find:'Cerca salvataggi',autoImport:'Carica ultimo salvataggio',autoOnStart:'Carica automaticamente il salvataggio più recente all’avvio',autoLoaded:'Ultimo salvataggio caricato automaticamente',saveLoaded:'Salvataggio importato',demo:'Prova demo',demoNotice:'DATI DIMOSTRATIVI · Nessun salvataggio reale utilizzato',
  noSave:'Importa il tuo salvataggio',noSaveDetail:'Carica il salvataggio più recente nella cartella di The Last Caretaker oppure scegli un file. Gli originali non vengono mai modificati.',
  found:'Salvataggi trovati',noneFound:'Nessun salvataggio rilevato. Puoi selezionarne uno manualmente.',profile:'Profilo',slot:'Slot',close:'Chiudi',
  fileChosen:'File selezionato. Scegli come importarlo:',newTimeline:'Importa come nuova partita',sameTimeline:'Confermo: stessa partita',watch:'Aggiorna automaticamente questo slot stabile',
  watching:'Monitoraggio attivo',stopWatch:'Ferma monitoraggio',refresh:'Rileggi',loading:'Lettura in corso…',error:'Ultima lettura non riuscita. Mantengo l’ultima vista valida.',
  world:'Partita',selectWorld:'Seleziona cronologia',noWorld:'Nessuna partita',build:'Build',format:'Formato',updated:'Ultima istantanea',source:'File locale',
  locations:'Località scoperte',quest:'Missioni',complete:'Completate',openQuest:'In corso',unknown:'Stato incerto',items:'Oggetti scoperti',scans:'Scansioni',
  locationList:'Località',search:'Cerca località',all:'Tutte',withOpen:'Attività note aperte',partial:'Copertura parziale',verified:'Copertura verificata',
  map:'Mappa conosciuta',mapEmpty:'Non abbiamo coordinate verificate per queste località.',mapHint:'Solo località scoperte con coordinate verificate; la lista resta completa.',
  zoom:'Zoom mappa',detail:'Dettaglio località',pickLocation:'Seleziona una località.',known:'Attività note',completed:'Completata',inProgress:'In corso',unknownStatus:'Stato non verificato',
  coverage:'Copertura non completa: non possiamo dire che il luogo sia concluso.',noRelations:'Non conosciamo ancora quali attività appartengano a questo luogo.',
  actions:'Azioni in questo luogo',activations:'Missioni attivate qui',turnIns:'Consegne qui',observations:'Osservazioni',manual:'Annotazione personale',verifiedSource:'Relazione verificata',
  oldBuild:'Build diversa: da rivalutare',addRelation:'Associa una missione',chooseQuest:'Missione registrata',chooseRole:'Tipo di relazione',evidence:'Prova / nota personale',
  taskScope:'Ambito della relazione',wholeQuest:'Intera missione',rawValue:'Valore grezzo',taskMissing:'Obiettivo non presente nell’ultima istantanea',unverifiedTask:'Il valore grezzo non indica il completamento.',evidenceHelp:'Per un’azione, conferma che l’intera missione o l’obiettivo selezionato si svolga qui. L’attivazione non prova dove si svolga l’azione. Gli stati degli obiettivi restano non verificati, anche con una missione completata.',
  confirm:'Conferma associazione',amend:'Correggi',remove:'Rimuovi',undo:'Annulla ultima modifica',cancel:'Annulla',save:'Salva modifica',
  global:'Missioni non associate interamente a un’azione locale',globalHint:'Una relazione su un singolo obiettivo non esaurisce la missione. Non sappiamo se gli altri obiettivi siano globali o locali. Nessuna attività sconosciuta è inventata.',
  tasks:'Dati obiettivi',compare:'Progresso rispetto alla precedente istantanea',newQuests:'Nuove missioni',newCompleted:'Nuove completate',newPlaces:'Nuove scoperte',noCompare:'Confronto non disponibile: continuità non verificabile.',
  rename:'Nome locale',renameHint:'Imposta un nome che riconosci, facoltativo e privato.',decoder:'Decoder',decoderBundled:'Decoder incluso',decoderConfigured:'Decoder selezionato',decoderMissing:'Nessun decoder selezionato',decoderHelp:'Il candidato include un decoder. Puoi sostituirlo con un eseguibile compatibile di cui ti fidi, solo per prove; non viene scaricato automaticamente.',
  chooseDecoder:'Seleziona decoder',clearDecoder:'Rimuovi selezione',privacy:'Dati locali',privacyHelp:'Il companion usa solo dati locali in un database separato. Non modifica il gioco, non invia telemetria.',delete:'Cancella cronologia locale',
  wkTitle:'Watchkeeper · osservazioni sperimentali',wkHelp:'Importa manualmente un JSON locale già esportato. Formato osservato beta 12; compatibilità con Update 8 non provata. Nessuna installazione di mod o collegamento in tempo reale.',
  wkBoundary:'Solo conteggi di record osservati, separati dal salvataggio: non indicano missioni completate, attività locali, catalogo o visita di luoghi. Non vengono collegati alla partita né salvati su disco.',
  wkPick:'Importa JSON locale',wkForget:'Dimentica osservazione',wkLast:'Importazione locale',wkQuestRecords:'Record missioni osservati',wkTaskRecords:'Record obiettivi osservati',wkUnavailable:'Non disponibile (non zero)',
  wkPosition:'Posizione non verificata',wkPlayer:'Giocatore',wkShip:'Nave',wkPresent:'Presente, non affidabile',wkAbsent:'Assente',wkNoJoin:'Build e partita non verificate. Nessun aggiornamento della mappa o dei progressi.',
  wkNone:'Nessuna osservazione in memoria.',wkReading:'Lettura JSON in corso…',wkPrevious:'L’ultima osservazione valida, se presente, resta in memoria.',
  wkErrors:{wk_invalid_file:'Seleziona un file JSON non vuoto.',wk_too_large:'File oltre il limite di 4 MiB.',wk_unstable:'Il file è cambiato durante la lettura. Riprova quando è stabile.',wk_invalid:'JSON o formato Watchkeeper non valido.',wk_unavailable:'Impossibile leggere il file locale.'} as Record<string,string>,
  spoilerWarning:'Mostrare gli identificativi interni può anticipare nomi e dettagli. Vuoi continuare?',language:'Lingua',version:'Candidato sperimentale · nessuna certificazione di completezza',
  roles:{action:'Azione',activation:'Attivazione',turnIn:'Consegna',observation:'Osservazione'},
  errors:{save_not_found:'Nessun salvataggio di partita trovato nella cartella standard. Puoi scegliere il file manualmente.',save_ambiguous:'Due salvataggi hanno la stessa data di modifica. Scegli quello corretto.',save_discovery_failed:'Impossibile leggere la cartella dei salvataggi.',save_unreadable:'Impossibile leggere il file. Verifica che il gioco abbia finito di scrivere.',decoder_missing:'Decoder assente o non accessibile; usa quello incluso.',decoder_failed:'Il decoder non è riuscito a leggere il salvataggio.',save_unsupported:'Formato del salvataggio non ancora supportato.',invalid_save:'File non valido o Account.sav.',unstable:'Il file è ancora in scrittura.',reader_unavailable:'Lettore non disponibile.',reader_timeout:'Tempo massimo di lettura superato.',reader_failed:'Il lettore non ha decodificato il file. Verifica compatibilità e decoder.',reader_invalid:'Risposta del lettore non valida.',invalid_snapshot:'Versione o formato non riconosciuto.',invalid_relation:'Associazione non valida.',duplicate_relation:'Associazione già registrata.',evidence_required:'Aggiungi una prova o una nota per l’azione.',unknown_world:'Cronologia non disponibile.',rollback_or_same_time:'Cronologia divergente o timestamp non crescente: importa come nuova cronologia.',different_world:'Partita diversa: importa come nuova cronologia.',progress_regressed:'Stato missioni precedente: importa come nuova cronologia.',discovery_regressed:'Scoperte regredite: importa come nuova cronologia.',unknown_time:'Istante non verificabile: importa come nuova cronologia.',watch_failed:'Rilettura sospesa dopo tre tentativi falliti. Seleziona nuovamente lo slot.',stale_snapshot:'Il salvataggio o la cronologia sono cambiati. Vista aggiornata: verifica la selezione e riprova.',mutation_busy:'Lettura in corso; riprova quando termina.',unexpected:'Operazione non riuscita.'} as Record<string,string>
 },
 en:{
  title:'TLC Companion',sub:'Explore with confidence · spoiler-free',offline:'Offline',safe:'Spoiler-safe',raw:'IDs visible',settings:'Settings',
  open:'Open save',find:'Find saves',autoImport:'Load latest save',autoOnStart:'Automatically load latest save at startup',autoLoaded:'Latest save loaded automatically',saveLoaded:'Save imported',demo:'Try demo',demoNotice:'DEMONSTRATION DATA · No real save used',
  noSave:'Import your save',noSaveDetail:'Load your most recent The Last Caretaker save automatically, or select a different save. Original files are never modified.',
  found:'Available saves',noneFound:'No saves found. You can select one manually.',profile:'Profile',slot:'Slot',close:'Close',
  fileChosen:'File selected. Choose how to import it:',newTimeline:'Import as new world',sameTimeline:'Confirm: same world',watch:'Automatically refresh this stable slot',
  watching:'Auto-refresh on',stopWatch:'Stop monitoring',refresh:'Re-read',loading:'Reading save…',error:'Latest reading failed. Keeping the last valid view.',
  world:'World',selectWorld:'Select timeline',noWorld:'No world',build:'Build',format:'Format',updated:'Last snapshot',source:'Local file',
  locations:'Discovered locations',quest:'Quests',complete:'Completed',openQuest:'In progress',unknown:'Unknown status',items:'Discovered items',scans:'Scans',
  locationList:'Locations',search:'Search locations',all:'All',withOpen:'Known open activities',partial:'Partial coverage',verified:'Verified coverage',
  map:'Known map',mapEmpty:'No verified coordinates are available for these locations.',mapHint:'Only discovered locations with verified coordinates; the list remains complete.',
  zoom:'Map zoom',detail:'Location detail',pickLocation:'Select a location.',known:'Known activities',completed:'Completed',inProgress:'In progress',unknownStatus:'Unverified status',
  coverage:'Incomplete coverage: we cannot say this location is finished.',noRelations:'We do not yet know which activities belong to this location.',
  actions:'Actions at this location',activations:'Quests activated here',turnIns:'Turn-ins here',observations:'Observations',manual:'Personal annotation',verifiedSource:'Verified relation',
  oldBuild:'Different build: needs review',addRelation:'Associate a quest',chooseQuest:'Registered quest',chooseRole:'Relation type',evidence:'Evidence / personal note',
  taskScope:'Relation scope',wholeQuest:'Whole quest',rawValue:'Raw value',taskMissing:'Objective absent from the latest snapshot',unverifiedTask:'Raw value does not indicate completion.',evidenceHelp:'For an action, confirm that the whole quest or selected objective takes place here. Activation does not prove where the action occurs. Objective status remains unverified even if the quest was completed.',
  confirm:'Confirm association',amend:'Correct',remove:'Remove',undo:'Undo last change',cancel:'Cancel',save:'Save changes',
  global:'Quests not fully associated with a local action',globalHint:'One objective relation is not the whole quest. Other objectives might be global or local. No unknown activity is invented.',
  tasks:'Objective data',compare:'Progress since previous snapshot',newQuests:'New quests',newCompleted:'New completions',newPlaces:'New discoveries',noCompare:'Comparison unavailable: continuity cannot be proven.',
  rename:'Local name',renameHint:'Set an optional, private name you recognize.',decoder:'Decoder',decoderBundled:'Bundled decoder',decoderConfigured:'Decoder selected',decoderMissing:'No decoder selected',decoderHelp:'The candidate bundles a decoder. You can override it with a compatible executable you trust for testing only; nothing is downloaded automatically.',
  chooseDecoder:'Choose decoder',clearDecoder:'Clear selection',privacy:'Local data',privacyHelp:'The companion uses only a separate local database. No game writes and no telemetry.',delete:'Delete local timeline',
  wkTitle:'Watchkeeper · experimental observations',wkHelp:'Manually import an existing local JSON export. Observed beta 12 format; Update 8 compatibility unproven. No mod installation or live connection.',
  wkBoundary:'Only counts of observed records, separate from the save: they do not represent completed quests, local activities, catalog coverage or visits. No world association and no disk persistence.',
  wkPick:'Import local JSON',wkForget:'Forget observation',wkLast:'Local import',wkQuestRecords:'Observed quest records',wkTaskRecords:'Observed objective records',wkUnavailable:'Unavailable (not zero)',
  wkPosition:'Unverified position',wkPlayer:'Player',wkShip:'Ship',wkPresent:'Present, unreliable',wkAbsent:'Absent',wkNoJoin:'Build and world not verified. No update to map or progress.',
  wkNone:'No observation in memory.',wkReading:'Reading JSON…',wkPrevious:'The last valid observation, if any, remains in memory.',
  wkErrors:{wk_invalid_file:'Select a nonempty JSON file.',wk_too_large:'File exceeds the 4 MiB limit.',wk_unstable:'The file changed while reading. Retry when stable.',wk_invalid:'Invalid JSON or Watchkeeper format.',wk_unavailable:'Unable to read the local file.'} as Record<string,string>,
  spoilerWarning:'Internal identifiers may reveal names and details. Continue?',language:'Language',version:'Experimental candidate · no completeness certification',
  roles:{action:'Action',activation:'Activation',turnIn:'Turn-in',observation:'Observation'},
  errors:{save_not_found:'No world save found in the default folder. Select a file manually.',save_ambiguous:'Two saves have the same modification time. Choose the correct one.',save_discovery_failed:'Could not read the save folder.',save_unreadable:'Unable to read the file. Wait until the game has finished writing.',decoder_missing:'Decoder missing or inaccessible; use the bundled decoder.',decoder_failed:'The decoder could not read this save.',save_unsupported:'Save format is not supported yet.',invalid_save:'Invalid save or Account.sav.',unstable:'File is still being written.',reader_unavailable:'Reader unavailable.',reader_timeout:'Read timed out.',reader_failed:'Reader could not decode the file. Check compatibility and decoder.',reader_invalid:'Invalid reader response.',invalid_snapshot:'Unrecognized version or format.',invalid_relation:'Invalid relation.',duplicate_relation:'Relation already exists.',evidence_required:'Add evidence or a note for the action.',unknown_world:'Timeline unavailable.',rollback_or_same_time:'Diverging timeline or non-increasing timestamp: import as new timeline.',different_world:'Different world: import as new timeline.',progress_regressed:'Older quest state: import as new timeline.',discovery_regressed:'Discoveries regressed: import as new timeline.',unknown_time:'Unverifiable timestamp: import as new timeline.',watch_failed:'Auto-refresh stopped after three failed attempts. Select the slot again.',stale_snapshot:'The save or timeline changed. View refreshed: verify your selection and retry.',mutation_busy:'Reading in progress; retry when finished.',unexpected:'Operation failed.'} as Record<string,string>
 }
};
function App(){
 const [plannerOpen,setPlannerOpen]=useState(false),[plannerVisited,setPlannerVisited]=useState(false);
 const [s,setS]=useState<State|null>(null),[picked,setPicked]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[zoom,setZoom]=useState(1);
 const [watch,setWatch]=useState(false),[slots,setSlots]=useState<Slot[]|null>(null),[settingsOpen,setSettingsOpen]=useState(false),[lastUndo,setLastUndo]=useState<string|null>(null);
 const [edit,setEdit]=useState<string|null>(null),[q,setQ]=useState('0'),[taskChoice,setTaskChoice]=useState('whole'),[role,setRole]=useState<Role>('action'),[evidence,setEvidence]=useState('');
 const [pending,setPending]=useState(false),[alias,setAlias]=useState('');
 const api=window.tlc;
 const update=async (promise:Promise<State>)=>{setPending(true);try{const next=await promise;setS(next);}finally{setPending(false);}};
 useEffect(()=>{let active=true;const load=()=>api.state().then(x=>{if(active)setS(x);});void load();const off=api.onChanged(()=>{void load();});return()=>{active=false;off();};},[api]);
 useEffect(()=>{document.documentElement.lang=s?.settings.language??'it';},[s?.settings.language]);
 useEffect(()=>{setPicked('');setEdit(null);setLastUndo(null);setEvidence('');setQ('0');setTaskChoice('whole');setAlias('');},[s?.world,s?.view.revision]);
 const t=labels[s?.settings.language??'it'];
 const v=s?.view;
 const available=useMemo(()=>v?.locations.filter(l=>(!search||l.label.toLowerCase().includes(search.toLowerCase()))&&(filter==='all'||(filter==='open'&&l.open>0)||(filter==='partial'&&l.coverage==='partial')||(filter==='verified'&&l.coverage==='verified')))??[],[v,search,filter]);
 const selected=available.find(l=>l.key===picked)??available[0];
 const questSelection=v?.quests.find(x=>x.key===q);
 const projectionRef:ProjectionRef={worldId:s?.world??null,revision:v?.revision??null};
 const changeLocation=(key:string)=>{setPicked(key);setEdit(null);setEvidence('');setQ('0');setTaskChoice('whole');setAlias('');};
 const status=(x:Status)=>({completed:t.completed,inProgress:t.inProgress,unknown:t.unknownStatus})[x];
 const removeRelation=(id:string)=>{setPending(true);api.remove(id,projectionRef).then(next=>{setS(next);if(!next.error)setLastUndo(id);}).finally(()=>setPending(false));};
 const undoRelation=(id:string)=>{setPending(true);api.undo(id,projectionRef).then(next=>{setS(next);if(!next.error)setLastUndo(null);}).finally(()=>setPending(false));};
 const submit=()=>{
  if(!selected||taskChoice==='missing')return;
  const draft:Draft={...projectionRef,poiKey:selected.key,questKey:q,taskKey:taskChoice==='whole'?null:taskChoice,role,evidence};
  setPending(true);
  (edit?api.amend(edit,draft):api.annotate(draft)).then(next=>{
   setS(next);if(!next.error){if(edit)setLastUndo(edit);setEdit(null);setEvidence('');setTaskChoice('whole');}
  }).finally(()=>setPending(false));
 };
 if(!s||!v)return <main className="boot">{t.title} · {t.loading}</main>;
 const blocked=s.busy||pending;
 const locale=s.settings.language==='it'?'it-IT':'en-GB';
 const date=(n:string|number|null)=>n?new Date(n).toLocaleString(locale):'—';
 const mapPts=available.filter(l=>l.coordinate);
 const xs=mapPts.map(p=>p.coordinate!.x),ys=mapPts.map(p=>p.coordinate!.y);
 const cx=xs.length?(Math.min(...xs)+Math.max(...xs))/2:0,cy=ys.length?(Math.min(...ys)+Math.max(...ys))/2:0;
 const span=Math.max(1,xs.length?Math.max(...xs)-Math.min(...xs):1,ys.length?Math.max(...ys)-Math.min(...ys):1);
 return <>
  <header className="top"><div className="brand"><div className="mark">T<span>L</span>C</div><div><h1>{t.title}</h1><p>{t.sub}</p></div></div>
   <div className="badges"><span className="tag good">● {t.offline}</span><button className="tag" onClick={()=>{if(s.settings.spoilers&&!confirm(t.spoilerWarning))return;void update(api.setSettings({...s.settings,spoilers:!s.settings.spoilers}));}}>{s.settings.spoilers?'◉ '+t.safe:'○ '+t.raw}</button>
   <button className="ghost" data-testid="settings" onClick={()=>setSettingsOpen(!settingsOpen)} aria-expanded={settingsOpen}>⚙ {t.settings}</button></div>
  </header>
  <nav className="pl-nav" aria-label={s.settings.language==='it'?'Sezioni':'Sections'}><button className={plannerOpen?'ghost':'secondary'} data-testid="planner-missions-tab" aria-pressed={!plannerOpen} onClick={()=>setPlannerOpen(false)}>{s.settings.language==='it'?'Missioni e salvataggi':'Quests and saves'}</button><button className={plannerOpen?'secondary':'ghost'} data-testid="planner-tab" aria-pressed={plannerOpen} onClick={()=>{setPlannerVisited(true);setPlannerOpen(true);}}>{s.settings.language==='it'?'Pianificatore impianti':'Plant planner'}</button></nav>
  <div hidden={!plannerOpen}>{plannerVisited&&<PlannerBoundary lang={s.settings.language}><Planner lang={s.settings.language} api={api}/></PlannerBoundary>}</div>
  <div hidden={plannerOpen}>
  <div className="toolbar">
   <button className="primary" data-testid="auto-import" disabled={blocked} onClick={()=>void update(api.autoImport())}>{t.autoImport}</button>
   <button className="secondary" disabled={blocked} onClick={()=>void update(api.pickSave())}>＋ {t.open}</button>
   <button className="secondary" disabled={blocked} onClick={()=>void api.discover().then(setSlots)}>{t.find}</button>
   <button className="ghost" disabled={blocked} data-testid="demo" onClick={()=>void update(api.demo())}>{t.demo}</button>
   <div className="spacer"/>
   <label>{t.world} <select value={s.demo?'demo':s.world??''} onChange={e=>void update(api.selectWorld(e.target.value))} disabled={blocked}><option value="">{t.selectWorld}</option>{s.demo&&<option value="demo">DEMO</option>}{s.worlds.map(w=><option key={w.id} value={w.id}>{w.label}</option>)}</select></label>
   {s.selection&&!s.selectionPending&&!s.demo&&<button className="secondary" disabled={blocked} onClick={()=>void update(api.refresh())}>{t.refresh}</button>}
   {s.watch&&<><span className="tag good">{t.watching}</span><button className="ghost" onClick={()=>void update(api.stopWatch())}>{t.stopWatch}</button></>}
  </div>
  {s.demo&&<div className="notice" role="status">{t.demoNotice}</div>}
  {blocked&&<div className="progress" role="status">{t.loading}</div>}
  {s.error&&<div className="alert" role="alert">{t.errors[s.error]??t.errors.unexpected} <small>{v.snapshot?t.error:''}</small></div>}
  {s.importNotice&&!s.error&&!s.demo&&<div data-testid="import-notice" className="notice" role="status">{s.importNotice==='auto_loaded'?t.autoLoaded:t.saveLoaded} · {v.totals.quests} {t.quest.toLowerCase()} · {v.totals.locations} {t.locations.toLowerCase()}</div>}
  {s.selectionPending&&!s.demo&&<div className="selection"><strong>{t.fileChosen}</strong><label className="check"><input type="checkbox" checked={watch} onChange={e=>setWatch(e.target.checked)}/>{t.watch}</label>
    <button className="primary" disabled={blocked} onClick={()=>void update(api.importSave({newWorld:true,watch}))}>{t.newTimeline}</button>
    <button className="secondary" disabled={!s.world||blocked} onClick={()=>void update(api.importSave({newWorld:false,watch}))}>{t.sameTimeline}</button>
    </div>}
  {slots!==null&&<div className="panel modal" role="dialog" aria-modal="false" aria-label={t.found}><div className="section-head"><h2>{t.found}</h2><button className="ghost" onClick={()=>setSlots(null)}>{t.close}</button></div>
   {slots.length===0?<p>{t.noneFound}</p>:<div className="slot-list">{slots.map(x=><button className="secondary" key={x.id} onClick={()=>{setSlots(null);void update(api.chooseSave(x.id));}}>{t.profile} {x.profile} · {t.slot} {x.slot}<small>{date(x.mtimeMs)} · {(x.size/1024/1024).toFixed(1)} MB</small></button>)}</div>}
  </div>}
  {settingsOpen&&<section className="panel settings"><div className="section-head"><h2>{t.settings}</h2><button className="ghost" onClick={()=>setSettingsOpen(false)}>{t.close}</button></div>
   <label>{t.language} <select value={s.settings.language} onChange={e=>void update(api.setSettings({...s.settings,language:e.target.value as Lang}))}><option value="it">Italiano</option><option value="en">English</option></select></label>
   <label className="check"><input type="checkbox" checked={s.settings.autoLoad} disabled={blocked} onChange={e=>void update(api.setSettings({...s.settings,autoLoad:e.target.checked}))}/>{t.autoOnStart}</label>
   <div><h3>{t.decoder}</h3><p>{t.decoderHelp}</p><span className="tag">{s.decoder?t.decoderConfigured:s.decoderBundled?t.decoderBundled:t.decoderMissing}</span> <button className="secondary" disabled={blocked} onClick={()=>void update(api.selectDecoder())}>{t.chooseDecoder}</button> <button className="ghost" disabled={!s.decoder||blocked} onClick={()=>void update(api.clearDecoder())}>{t.clearDecoder}</button></div>
   <div><h3>{t.privacy}</h3><p>{t.privacyHelp}</p><button className="danger" disabled={!s.world||s.demo||blocked} onClick={()=>void update(api.deleteWorld())}>{t.delete}</button></div>
   <div className="watchkeeper-panel" aria-label={t.wkTitle}>
    <h3>{t.wkTitle}</h3><p>{t.wkHelp}</p><p>{t.wkBoundary}</p>
    <div className="entry-actions"><button className="secondary" data-testid="watchkeeper-pick" disabled={s.watchkeeper.busy||blocked} onClick={()=>void update(api.pickWatchkeeper())}>{t.wkPick}</button>
    <button className="ghost" data-testid="watchkeeper-forget" disabled={s.watchkeeper.busy||blocked||(!s.watchkeeper.summary&&!s.watchkeeper.error)} onClick={()=>void update(api.forgetWatchkeeper())}>{t.wkForget}</button></div>
    {s.watchkeeper.busy&&<p role="status">{t.wkReading}</p>}
    {s.watchkeeper.error&&<p className="wk-error" role="alert">{t.wkErrors[s.watchkeeper.error]??t.wkErrors.wk_unavailable} {t.wkPrevious}</p>}
    {s.watchkeeper.summary?<div className="wk-summary" data-testid="watchkeeper-summary">
      <small>{t.wkLast}: {date(s.watchkeeper.summary.importedAt)} · {t.wkPosition}</small>
      <dl><div><dt>{t.wkQuestRecords}</dt><dd>{s.watchkeeper.summary.questRecords??t.wkUnavailable}</dd></div><div><dt>{t.wkTaskRecords}</dt><dd>{s.watchkeeper.summary.taskRecords??t.wkUnavailable}</dd></div>
      <div><dt>{t.wkPlayer}</dt><dd>{s.watchkeeper.summary.playerPositionPresent?t.wkPresent:t.wkAbsent}</dd></div><div><dt>{t.wkShip}</dt><dd>{s.watchkeeper.summary.shipPositionPresent?t.wkPresent:t.wkAbsent}</dd></div></dl>
      <p>{t.wkNoJoin}</p></div>:<p className="muted">{t.wkNone}</p>}
   </div>
  </section>}
  {!v.snapshot?<main className="empty panel"><div className="empty-icon">◎</div><h2>{t.noSave}</h2><p>{t.noSaveDetail}</p><button className="primary" disabled={blocked} onClick={()=>void update(api.autoImport())}>{t.autoImport}</button> <button className="secondary" disabled={blocked} onClick={()=>void update(api.pickSave())}>{t.open}</button></main>:
  <main>
   <div className="meta"><span>{t.build}: <b>{v.snapshot.gameBuild}</b></span><span>{t.format}: <b>{v.snapshot.formatVersion}</b></span><span>{t.updated}: <b>{date(v.snapshot.savedAt)}</b></span><span>◉ {t.source}</span></div>
   <div className="stats">
    {[[t.locations,v.totals.locations,'cyan'],[t.quest,v.totals.quests,'white'],[t.complete,v.totals.complete,'green'],[t.openQuest,v.totals.open,'amber'],[t.items,v.totals.items,'white'],[t.scans,v.totals.scans,'white']].map(([label,count,color])=><div className="stat" key={label}><span>{label}</span><strong className={String(color)}>{count}</strong></div>)}
   </div>
   <div className="layout">
    <section className="panel left"><div className="section-head"><h2>{t.locationList}</h2><span className="tag">{available.length}</span></div>
      <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label={t.locationList} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{t.all}</option><option value="open">{t.withOpen}</option><option value="partial">{t.partial}</option><option value="verified">{t.verified}</option></select>
      <div className="poi-list">{available.map(l=><button data-testid="poi-row" key={l.key} className={'poi '+(selected?.key===l.key?'active':'')} aria-pressed={selected?.key===l.key} onClick={()=>changeLocation(l.key)}><span className="poi-name">◉ {l.label}</span><span className="poi-detail">{l.done}/{l.known} {t.known.toLowerCase()} · {l.coverage==='partial'?'◌ '+t.partial:'✓ '+t.verified}</span></button>)}</div>
    </section>
    <section className="panel map"><div className="section-head"><h2>{t.map}</h2><div className="zoom"><button className="ghost" aria-label={t.zoom+' −'} onClick={()=>setZoom(z=>Math.max(1,z-.25))}>−</button><button className="ghost" aria-label={t.zoom+' +'} onClick={()=>setZoom(z=>Math.min(4,z+.25))}>+</button></div></div>
     <div className="map-grid">
      {!mapPts.length?<p className="map-empty">⌖<br/>{t.mapEmpty}</p>:<svg viewBox="0 0 300 300" aria-label={t.map}>
       <g transform={`translate(150 150) scale(${zoom}) translate(-150 -150)`}>
        {mapPts.map(p=>{
          const x=150+(p.coordinate!.x-cx)/span*210,y=150-(p.coordinate!.y-cy)/span*210;
          return <g key={p.key} role="button" tabIndex={0} aria-label={p.label} onClick={()=>changeLocation(p.key)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();changeLocation(p.key);}}} className="map-point"><circle cx={x} cy={y} r={selected?.key===p.key?9:6} fill={selected?.key===p.key?'#f7bd61':'#7edbd8'}/><text x={x+10} y={y-10}>{p.label}</text></g>;
        })}
       </g>
      </svg>}
     </div><p className="muted">{t.mapHint}</p>
     {v.comparison&&<div className="comparison"><h3>{t.compare}</h3>{v.comparison.reason?<p>{t.noCompare}</p>:<ul><li>{t.newQuests}: {v.comparison.activated}</li><li>{t.newCompleted}: {v.comparison.completed}</li><li>{t.newPlaces}: {v.comparison.newLocations}</li></ul>}</div>}
    </section>
    <section className="panel detail" data-testid="poi-detail"><div className="section-head"><h2>{t.detail}</h2></div>
     {!selected?<p>{t.pickLocation}</p>:<>
      <h2 className="detail-title" data-testid="poi-selected-title">{selected.label}</h2><form className="alias-form" onSubmit={e=>{e.preventDefault();void update(api.rename(selected.key,alias,projectionRef));setAlias('');}}><label>{t.rename}<input maxLength={100} value={alias} placeholder={t.renameHint} onChange={e=>setAlias(e.target.value)}/></label><button className="ghost" type="submit" disabled={blocked}>{t.save}</button></form><div className="mini-stats"><span><strong>{selected.done}</strong><small>{t.complete}</small></span><span><strong>{selected.open}</strong><small>{t.openQuest}</small></span><span><strong>{selected.unknown}</strong><small>{t.unknown}</small></span></div>
      <div className="coverage"><b>{selected.coverage==='verified'?`${t.verified} · ${selected.percentage}%`:t.partial}</b>{selected.coverage==='partial'&&<small>{t.coverage}</small>}</div>
      {!selected.entries.length&&<p className="muted">{t.noRelations}</p>}
      {(['action','activation','turnIn','observation'] as Role[]).map(r=>{
        const entries=selected.entries.filter(e=>e.role===r);if(!entries.length)return null;
        return <div key={r} className="relation-group"><h3>{({action:t.actions,activation:t.activations,turnIn:t.turnIns,observation:t.observations})[r]}</h3>
         {entries.map(e=><article key={e.relationId} className="entry"><div><b>{e.label}{e.taskSpecific?' · '+(e.taskLabel??t.taskMissing):''}</b><span className={'state '+e.status}>{status(e.status)}</span></div>
          <small>{e.source==='manual'?t.manual:t.verifiedSource}{!e.buildMatch?' · '+t.oldBuild:''}</small>{e.taskSpecific&&<small>{e.taskAvailable?`${t.rawValue}: ${e.rawValue} · ${t.unverifiedTask}`:t.taskMissing}</small>}{e.evidence&&<p>{e.evidence}</p>}
          {e.source==='manual'&&<div className="entry-actions"><button disabled={blocked} className="ghost" onClick={()=>{setEdit(e.relationId);setQ(e.questKey);setTaskChoice(e.taskSpecific?(e.taskKey??'missing'):'whole');setRole(e.role);setEvidence(e.evidence??'');}}>{t.amend}</button><button disabled={blocked} className="ghost" onClick={()=>removeRelation(e.relationId)}>{t.remove}</button></div>}
         </article>)}
        </div>;
      })}
      <form className="relation-form" onSubmit={e=>{e.preventDefault();submit();}}><h3>{edit?t.amend:t.addRelation}</h3>
       <label>{t.chooseQuest}<select value={q} onChange={e=>{setQ(e.target.value);setTaskChoice('whole');}}>{v.quests.map(q=><option key={q.key} value={q.key}>{q.label} · {status(q.status)}</option>)}</select></label>
       <label>{t.taskScope}<select value={taskChoice} onChange={e=>setTaskChoice(e.target.value)}><option value="whole">{t.wholeQuest}</option>{taskChoice==='missing'&&<option value="missing" disabled>{t.taskMissing}</option>}{questSelection?.tasks.map(o=><option key={o.key} value={o.key}>{o.label} · {t.rawValue}: {o.rawValue} · {t.unknownStatus}</option>)}</select></label>
       <label>{t.chooseRole}<select value={role} onChange={e=>setRole(e.target.value as Role)}>{(Object.keys(t.roles) as Role[]).map(r=><option value={r} key={r}>{t.roles[r]}</option>)}</select></label>
       <label>{t.evidence}<textarea value={evidence} maxLength={1000} rows={2} onChange={e=>setEvidence(e.target.value)} required={role==='action'}/></label>
       <p className="muted">{t.evidenceHelp}</p><div className="entry-actions"><button type="submit" className="primary" disabled={blocked||!questSelection||taskChoice==='missing'||(role==='action'&&!evidence.trim())}>{edit?t.save:t.confirm}</button>{edit&&<button type="button" className="ghost" onClick={()=>{setEdit(null);setEvidence('');setTaskChoice('whole');}}>{t.cancel}</button>}{lastUndo&&<button type="button" className="ghost" disabled={blocked} onClick={()=>undoRelation(lastUndo)}>{t.undo}</button>}</div>
      </form>
     </>}
    </section>
   </div>
   <section className="panel global"><div className="section-head"><h2>{t.global}</h2><span className="tag">{v.globalQuests.length}</span></div><p className="muted">{t.globalHint}</p><div className="quest-grid">{v.globalQuests.map(q=><article className="entry" key={q.key}><b>{q.label}</b><span className={'state '+q.status}>{status(q.status)}</span><small>{t.tasks}: {q.taskCount}</small>{q.tasks.length>0&&<details><summary>{t.tasks} · {t.unknownStatus}</summary><ul className="raw-tasks">{q.tasks.map(o=><li key={o.key}>{o.label}: {o.rawValue} ({t.rawValue})</li>)}</ul><small>{t.unverifiedTask}</small></details>}</article>)}</div></section>
  </main>}
  </div>
  <footer>{t.version}</footer>
 </>;
}
createRoot(document.getElementById('root')!).render(<App/>);

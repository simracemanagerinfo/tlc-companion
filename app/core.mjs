/** Pure, spoiler-safe progress projection. All identifiers are opaque, not display names. */
export const roles = ['activation','action','turnIn','observation'];
const statuses = new Set(['completed','inProgress','unknown']);
const uniq = xs => [...new Set(xs)];
const str = x => typeof x === 'string' && x.length > 0 && x.length <= 2048;
const fail = () => { throw new Error('invalid_snapshot'); };
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const max = 50000;
function strings(x) {
  if (!Array.isArray(x) || x.length > max || !x.every(str)) fail();
  return uniq(x);
}
function coordinate(p) {
  return object(p) && Number.isFinite(p.x) && Number.isFinite(p.y) ? {x:p.x,y:p.y} : null;
}
export function normalizeSnapshot(s) {
  if (!object(s) || s.schemaVersion !== 1 || !str(s.gameBuild) || ![30,31].includes(s.formatVersion)
      || !/^[0-9a-f]{64}$/i.test(s.contentHash) || !object(s.discoveries)
      || s.source !== 'save' || !Array.isArray(s.quests) || s.quests.length > max) fail();
  if (s.savedAt !== null && (!str(s.savedAt) || !Number.isFinite(Date.parse(s.savedAt)))) fail();
  if (s.worldKey !== null && !str(s.worldKey)) fail();
  const ids = new Set();
  const quests = s.quests.map(q => {
    if (!object(q) || !str(q.id) || !str(q.assetType) || !statuses.has(q.status) || typeof q.rawStatus !== 'string'
      || !Array.isArray(q.tasks) || q.tasks.length > 256 || ids.has(JSON.stringify([q.assetType,q.id]))) fail();
    ids.add(JSON.stringify([q.assetType,q.id]));
    const keys = new Set();
    const tasks = q.tasks.map(t => {
      if (!object(t) || !str(t.key) || !Number.isSafeInteger(t.value) || t.value < 0 || t.value > 0xffffffff || keys.has(t.key)) fail();
      keys.add(t.key); return {key:t.key,value:t.value};
    });
    return {id:q.id,assetType:q.assetType,status:q.status,rawStatus:q.rawStatus,tasks};
  });
  const discoveries = {};
  for (const k of ['locations','items','professions','gameVersions']) discoveries[k] = strings(s.discoveries[k]);
  const locations = [];
  if (!Array.isArray(s.locations) || s.locations.length > max) fail();
  const seen = new Set();
  for (const l of s.locations) {
    if (!object(l) || !str(l.id) || seen.has(l.id)) fail();
    seen.add(l.id);
    // Keep coordinates only for locations explicitly discovered in this save.
    const xy = coordinate(l);
    if (xy && discoveries.locations.includes(l.id)) locations.push({id:l.id,...xy});
  }
  return {schemaVersion:1,gameBuild:s.gameBuild,formatVersion:s.formatVersion,savedAt:s.savedAt,source:'save',
    contentHash:s.contentHash.toLowerCase(),worldKey:s.worldKey,quests,discoveries,scans:strings(s.scans),locations,
    playerPosition:coordinate(s.playerPosition),shipPosition:coordinate(s.shipPosition),
    // Do not surface arbitrary decoder strings, which might contain sensitive paths.
    warnings:Array.isArray(s.warnings) ? s.warnings.length : 0};
}
export function questKey(q) { return JSON.stringify([q.assetType,q.id]); }
export function chronology(previous,current) {
  if (!previous || !current || !previous.savedAt || !current.savedAt) return {safe:false,reason:'unknown_time'};
  if (Date.parse(current.savedAt) <= Date.parse(previous.savedAt)) return {safe:false,reason:'rollback_or_same_time'};
  if (previous.worldKey && current.worldKey && previous.worldKey !== current.worldKey) return {safe:false,reason:'different_world'};
  const now=new Map(current.quests.map(q=>[questKey(q),q]));
  const old=new Map(previous.quests.map(q=>[questKey(q),q]));
  // Conservative: missing quests, reversed completion, fewer discovered locations suggest diverging timeline.
  for (const [k,v] of old) if (!now.has(k) || (v.status==='completed' && now.get(k).status !== 'completed')) return {safe:false,reason:'progress_regressed'};
  if (previous.discoveries.locations.some(x=>!current.discoveries.locations.includes(x))) return {safe:false,reason:'discovery_regressed'};
  const activated = current.quests.filter(q=>!old.has(questKey(q))).map(questKey);
  const completed = current.quests.filter(q=>q.status==='completed' && old.get(questKey(q))?.status !== 'completed').map(questKey);
  const newLocations = current.discoveries.locations.filter(x=>!previous.discoveries.locations.includes(x));
  return {safe:true,reason:null,activated,completed,newLocations};
}
/**
 * Proximity proposals are deliberately non-confirming. A location discovered in the interval
 * is not a position. A save's end position is not the event position. Require two actual
 * location/position observations, short interval, one compatible POI and a known threshold.
 */
export function proximityProposals(previous,current,{radius,maxSeconds}={}) {
  const d=chronology(previous,current);
  if (!d.safe || !previous.playerPosition || !current.playerPosition || !Number.isFinite(radius) || radius<=0
    || !Number.isFinite(maxSeconds) || maxSeconds<=0 || (Date.parse(current.savedAt)-Date.parse(previous.savedAt))/1000>maxSeconds) return [];
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  if (dist(previous.playerPosition,current.playerPosition)>radius) return [];
  const compatible=current.locations.filter(l=>dist(l,current.playerPosition)<=radius && dist(l,previous.playerPosition)<=radius);
  if (compatible.length!==1) return [];
  if (!d.newLocations.includes(compatible[0].id) || d.newLocations.length!==1) return [];
  return d.activated.map(questKey=>({questKey,poiId:compatible[0].id,role:'activation',source:'proximity',confidence:'unverified'}));
}
function safeLabel(id, index, language, spoilers, type) {
  if (!spoilers) return id;
  return (language==='it' ? ({poi:'Località',quest:'Missione',task:'Obiettivo'})[type] : ({poi:'Location',quest:'Quest',task:'Objective'})[type])+' '+String(index+1).padStart(2,'0');
}
function coverageFor(snapshot, relations, locationId, coverage) {
  // A local manual annotation never certifies catalog coverage. Even on verified coverage,
  // denominator must be positive, each objective explicitly applicable, status understood.
  const cert=coverage.find(c=>c.poiId===locationId && c.build===snapshot.gameBuild && c.verified===true
    && typeof c.evidence==='string' && c.evidence.length>0);
  const local=relations.filter(r=>r.poiId===locationId && r.role==='action' && r.source==='verified' && r.build===snapshot.gameBuild);
  return Boolean(cert && local.length>0);
}
/**
 * Projection exposes scan/item totals only, never raw IDs for undiscovered content; spoiler
 * mode uses stable opaque ordinal labels for discovered IDs (internal IDs may be lore).
 * User annotations are counted separately from verified catalog entries.
 */
export function project(snapshot,relations=[],{language='it',spoilers=true,coverage=[],comparison=null,aliases={}}={}) {
  if (!snapshot) return {snapshot:null,locations:[],quests:[],globalQuests:[],totals:{locations:0,quests:0,complete:0,open:0,unknown:0,items:0,scans:0},comparison:null};
  const poiIds=snapshot.discoveries.locations;
  const questIds=snapshot.quests.map(questKey);
  // Renderer keys are transient numeric indices in spoiler mode (prevents search/DOM ID leaks).
  const keyFor=(k,keys)=>String(keys.indexOf(k));
  const taskView=(task,i)=>({key:String(i),label:safeLabel(task.key,i,language,spoilers,'task'),rawValue:task.value,status:'unknown'});
  const qView=(q,i)=>({key:String(i),label:safeLabel(q.id,i,language,spoilers,'quest'),status:q.status,taskCount:q.tasks.length,tasks:q.tasks.map(taskView)});
  const quests=snapshot.quests.map(qView);
  const poiView=poiIds.map((id,i)=>{
    const entries=[], actions=[];
    for (const r of relations) {
      if (r.poiId!==id || !roles.includes(r.role)) continue;
      const qi=questIds.indexOf(r.questKey);
      if (qi<0) continue; // never leak missions not yet registered in current save
      const q=quests[qi], taskSpecific=r.taskKey!=null;
      const ti=taskSpecific?snapshot.quests[qi].tasks.findIndex(t=>t.key===r.taskKey):-1;
      const task=ti>=0?q.tasks[ti]:null;
      // TaskProgress semantics aren't verified, even if parent quest is completed.
      // Keep unavailable task relationships, but do not expose their unobserved raw ID or value.
      const status=taskSpecific?'unknown':q.status;
      const entry={relationId:r.id,questKey:q.key,label:q.label,role:r.role,status,source:r.source,
        evidence:spoilers ? null : r.evidence??null,taskSpecific,taskKey:task?.key??null,taskLabel:task?.label??null,
        rawValue:task?.rawValue??null,taskAvailable:taskSpecific?task!==null:true,buildMatch:r.build===snapshot.gameBuild};
      entries.push(entry);
      if(entry.role==='action' && entry.buildMatch)actions.push({entry,questId:r.questKey,rawTaskKey:r.taskKey??null});
    }
    // Count each raw task identity separately, even across a reorder or a missing observation.
    // Whole quest is a summary when the same local quest has individual task actions, not an
    // extra activity. It may still be displayed and edited separately.
    const taskQuests=new Set(actions.filter(a=>a.rawTaskKey!==null).map(a=>a.questId));
    const unique=new Map();
    for(const a of actions) {
      if(a.rawTaskKey===null&&taskQuests.has(a.questId))continue;
      const k=JSON.stringify([a.questId,a.rawTaskKey]);
      if(!unique.has(k)) unique.set(k,a.entry);
    }
    const list=[...unique.values()];
    const done=list.filter(e=>e.status==='completed').length;
    const open=list.filter(e=>e.status==='inProgress').length;
    const unknown=list.length-done-open;
    const coords=snapshot.locations.find(l=>l.id===id);
    const certified=coverageFor(snapshot,relations,id,coverage) && list.length>0 &&
      unknown===0 && list.every(e=>e.source==='verified');
    return {key:keyFor(id,poiIds),label:typeof aliases[id]==='string'&&aliases[id]?aliases[id]:safeLabel(id,i,language,spoilers,'poi'),coordinate:coords?{x:coords.x,y:coords.y}:null,
      entries,known:done+open+unknown,done,open,unknown,coverage:certified?'verified':'partial',
      percentage:certified?Math.round(done/list.length*100):null};
  });
  const assigned=new Set(relations.filter(r=>r.role==='action' && r.taskKey==null && r.build===snapshot.gameBuild && poiIds.includes(r.poiId)).map(r=>r.questKey));
  const globalQuests=quests.filter((_,i)=>!assigned.has(questIds[i]));
  const totals={locations:poiIds.length,quests:quests.length,complete:quests.filter(q=>q.status==='completed').length,
    open:quests.filter(q=>q.status==='inProgress').length,unknown:quests.filter(q=>q.status==='unknown').length,
    items:snapshot.discoveries.items.length,scans:snapshot.scans.length};
  return {snapshot:{gameBuild:snapshot.gameBuild,formatVersion:snapshot.formatVersion,savedAt:snapshot.savedAt,source:snapshot.source,warnings:snapshot.warnings},
    locations:poiView,quests,globalQuests,totals,comparison:comparison?.safe ? {activated:comparison.activated.length,completed:comparison.completed.length,newLocations:comparison.newLocations.length}:comparison?{reason:comparison.reason}:null};
}
export function resolveRelation(snapshot,input) {
  if (!snapshot || !object(input) || !roles.includes(input.role) || typeof input.poiKey!=='string' || typeof input.questKey!=='string' || !/^\d+$/.test(input.poiKey) || !/^\d+$/.test(input.questKey)) throw new Error('invalid_relation');
  const poiId=snapshot.discoveries.locations[Number(input.poiKey)], q=snapshot.quests[Number(input.questKey)];
  if (!poiId || !q) throw new Error('invalid_relation');
  let taskKey=null;
  if(input.taskKey!=null){
    if(typeof input.taskKey!=='string'||!/^\d+$/.test(input.taskKey)||!q.tasks[Number(input.taskKey)])throw new Error('invalid_relation');
    taskKey=q.tasks[Number(input.taskKey)].key;
  }
  const evidence=String(input.evidence??'').trim();
  if (input.role==='action' && !evidence) throw new Error('evidence_required');
  if (evidence.length>1000) throw new Error('invalid_relation');
  return {poiId,questKey:questKey(q),role:input.role,source:'manual',build:snapshot.gameBuild,evidence,taskKey};
}

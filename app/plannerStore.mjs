import {DatabaseSync} from 'node:sqlite';
const MAX_BYTES=256*1024,MAX_PROJECTS=64;
const NODE_TYPES=new Set(['solar','wind','battery','generator','distillation','tank','consumer','source','sink']);
const within=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const isId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
const string=(v,n)=>typeof v==='string'&&v.length<=n;
function safeData(v,depth=0){
 if(depth>10)return false;
 if(v===null||typeof v==='boolean')return true;
 if(typeof v==='number')return Number.isFinite(v);
 if(typeof v==='string')return v.length<=2048;
 if(Array.isArray(v))return v.length<=500&&v.every(x=>safeData(x,depth+1));
 return plain(v)&&Object.keys(v).length<=128&&Object.entries(v).every(([k,x])=>k.length<=100&&!['__proto__','constructor','prototype'].includes(k)&&safeData(x,depth+1));
}
export function validPlannerDocument(project){
 if(!plain(project)||project.schemaVersion!==1||!isId(project.id)||!string(project.name,100)||!project.name.trim()||!string(project.build,100)||!Array.isArray(project.nodes)||project.nodes.length>120||!Array.isArray(project.connections)||project.connections.length>400||!safeData(project))return false;
 if(Buffer.byteLength(JSON.stringify(project),'utf8')>MAX_BYTES)return false;
 if(!within(project.hours,0,8760)||!within(project.margin,0,10)||!within(project.dayHours,0,24)||!within(project.nightHours,0,24)||!(project.windFactor===null||within(project.windFactor,0,1))||!(project.solarFactor===null||within(project.solarFactor,0,1)))return false;
 const ids=new Set();
 for(const n of project.nodes){
  if(!plain(n)||!isId(n.id)||ids.has(n.id)||!NODE_TYPES.has(n.type)||!string(n.label,100)||!Number.isSafeInteger(n.quantity)||n.quantity<1||n.quantity>10000||!within(n.utilization,0,1)||typeof n.enabled!=='boolean'||!within(n.rotation,0,359)||(n.zone!==undefined&&!string(n.zone,100))||typeof n.x!=='number'||typeof n.y!=='number'||Math.abs(n.x)>100000||Math.abs(n.y)>100000||!plain(n.params)||!plain(n.provenance))return false;
  ids.add(n.id);
 }
 const edges=new Set();
 for(const c of project.connections){
  if(!plain(c)||!isId(c.id)||edges.has(c.id)||!plain(c.from)||!plain(c.to)||!ids.has(c.from.nodeId)||!ids.has(c.to.nodeId)||!string(c.from.portId,100)||!string(c.to.portId,100))return false;
  edges.add(c.id);
 }
 return true;
}
/** Planner-only SQLite database. No game paths or mission database references. */
export class PlannerStore{
 constructor(file){this.db=new DatabaseSync(file);this.db.exec('CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,document TEXT NOT NULL,updated INTEGER NOT NULL)');}
 list(){return this.db.prepare('SELECT document FROM projects ORDER BY updated DESC,id').all().map(row=>{const p=JSON.parse(row.document);if(!validPlannerDocument(p))throw Error('planner_invalid_document');return p;});}
 save(project){if(!validPlannerDocument(project))throw Error('planner_invalid_document');const exists=this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(project.id);if(!exists&&this.db.prepare('SELECT count(*) AS n FROM projects').get().n>=MAX_PROJECTS)throw Error('planner_limit');this.db.prepare('INSERT INTO projects(id,document,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document,updated=excluded.updated').run(project.id,JSON.stringify(project),Date.now());return true;}
 delete(id){if(!isId(id))throw Error('planner_invalid_document');return this.db.prepare('DELETE FROM projects WHERE id=?').run(id).changes>0;}
 close(){this.db.close();}
}

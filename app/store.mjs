import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {normalizeSnapshot,chronology,project,resolveRelation} from './core.mjs';
export class Store {
  constructor(path) {
    this.db=new DatabaseSync(path);
    const version=this.db.prepare('PRAGMA user_version').get().user_version;
    if(![0,1,2].includes(version)){this.db.close();throw new Error('unsupported_database');}
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;');
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.db.exec(`
      CREATE TABLE IF NOT EXISTS worlds(id TEXT PRIMARY KEY, label TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY, world TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        content_hash TEXT NOT NULL, observed_at TEXT, data TEXT NOT NULL, UNIQUE(world,content_hash));
      CREATE TABLE IF NOT EXISTS relations(id TEXT PRIMARY KEY, world TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        poi_id TEXT NOT NULL,quest_key TEXT NOT NULL,role TEXT NOT NULL,source TEXT NOT NULL,build TEXT NOT NULL,
        evidence TEXT NOT NULL,task_key TEXT, deleted INTEGER NOT NULL DEFAULT 0);
      DROP INDEX IF EXISTS relations_active;
      CREATE UNIQUE INDEX IF NOT EXISTS relations_active_v2 ON relations(world,poi_id,quest_key,role,build,COALESCE(task_key,'')) WHERE deleted=0;
      CREATE TABLE IF NOT EXISTS aliases(world TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        poi_id TEXT NOT NULL,label TEXT NOT NULL,PRIMARY KEY(world,poi_id));
      CREATE TABLE IF NOT EXISTS relation_edits(old_id TEXT PRIMARY KEY,new_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      PRAGMA user_version=2;`);
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');this.db.close();throw e;}
  }
  worlds() { return this.db.prepare('SELECT id,label FROM worlds ORDER BY rowid DESC').all(); }
  set(key,value) { this.db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value)); }
  get(key,fallback) { const r=this.db.prepare('SELECT value FROM settings WHERE key=?').get(key); return r ? JSON.parse(r.value):fallback; }
  revision(world) {
    return this.db.prepare('SELECT id FROM snapshots WHERE world=? ORDER BY id DESC LIMIT 1').get(world)?.id??null;
  }
  assertProjection(world,ref) {
    if(!ref || ref.worldId!==world || !world || ref.revision==null || ref.revision!==this.revision(world))throw new Error('stale_snapshot');
  }
  latest(world,offset=0) {
    const row=this.db.prepare('SELECT data FROM snapshots WHERE world=? ORDER BY id DESC LIMIT 1 OFFSET ?').get(world,offset);
    return row?JSON.parse(row.data):null;
  }
  import(raw,{worldId=null}={}) {
    const snapshot=normalizeSnapshot(raw);
    const current=worldId?this.latest(worldId):null;
    if(worldId && !this.db.prepare('SELECT 1 FROM worlds WHERE id=?').get(worldId)) throw new Error('unknown_world');
    if(worldId && this.db.prepare('SELECT 1 FROM snapshots WHERE world=? AND content_hash=?').get(worldId,snapshot.contentHash))
      return {worldId,duplicate:true};
    const comparison=current?chronology(current,snapshot):null;
    if (comparison && !comparison.safe) return {needsNewWorld:true,reason:comparison.reason};
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if(!worldId) {
        worldId=randomUUID(); const count=this.db.prepare('SELECT COUNT(*) AS n FROM worlds').get().n;
        this.db.prepare('INSERT INTO worlds VALUES(?,?)').run(worldId,'#'+(count+1));
      }
      this.db.prepare('INSERT INTO snapshots(world,content_hash,observed_at,data) VALUES(?,?,?,?)').run(worldId,snapshot.contentHash,snapshot.savedAt,JSON.stringify(snapshot));
      this.db.exec('COMMIT');
      return {worldId,duplicate:false};
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  relations(world) {
    return this.db.prepare('SELECT id,poi_id AS poiId,quest_key AS questKey,role,source,build,evidence,task_key AS taskKey FROM relations WHERE world=? AND deleted=0 ORDER BY rowid').all(world);
  }
  annotate(world,input) {
    const r=resolveRelation(this.latest(world),input);
    if(this.db.prepare('SELECT 1 FROM relations WHERE world=? AND poi_id=? AND quest_key=? AND role=? AND build=? AND task_key IS ? AND deleted=0').get(world,r.poiId,r.questKey,r.role,r.build,r.taskKey)) throw new Error('duplicate_relation');
    const id=randomUUID();
    this.db.prepare('INSERT INTO relations(id,world,poi_id,quest_key,role,source,build,evidence,task_key) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(id,world,r.poiId,r.questKey,r.role,r.source,r.build,r.evidence,r.taskKey);
    return id;
  }
  remove(world,id) { return this.db.prepare('UPDATE relations SET deleted=1 WHERE world=? AND id=? AND source=? AND deleted=0').run(world,id,'manual').changes===1; }
  undoRemove(world,id) {
    const row=this.db.prepare('SELECT * FROM relations WHERE world=? AND id=? AND deleted=1 AND source=?').get(world,id,'manual');
    if(!row) return false;
    const edit=this.db.prepare('SELECT new_id FROM relation_edits WHERE old_id=?').get(id);
    this.db.exec('BEGIN IMMEDIATE');
    try{
      if(edit){
        if(!this.remove(world,edit.new_id)){this.db.exec('ROLLBACK');return false;} // undo latest correction first
        this.db.prepare('DELETE FROM relation_edits WHERE old_id=?').run(id);
      }
      if(this.db.prepare('SELECT 1 FROM relations WHERE world=? AND poi_id=? AND quest_key=? AND role=? AND build=? AND task_key IS ? AND deleted=0').get(world,row.poi_id,row.quest_key,row.role,row.build,row.task_key)) {
        this.db.exec('ROLLBACK'); return false;
      }
      this.db.prepare('UPDATE relations SET deleted=0 WHERE world=? AND id=?').run(world,id);
      this.db.exec('COMMIT'); return true;
    } catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  amend(world,id,input) {
    const r=resolveRelation(this.latest(world),input), old=this.db.prepare('SELECT * FROM relations WHERE world=? AND id=? AND deleted=0 AND source=?').get(world,id,'manual');
    if(!old) throw new Error('invalid_relation');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.remove(world,id); const newId=this.annotate(world,input); this.db.prepare('INSERT OR REPLACE INTO relation_edits VALUES(?,?)').run(id,newId); this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  rename(world,key,label) {
    if(typeof key!=='string'||!/^\d+$/.test(key)||typeof label!=='string'||label.trim().length>100)throw new Error('invalid_relation');
    const poiId=this.latest(world)?.discoveries.locations[Number(key)];
    if(!poiId)throw new Error('invalid_relation');
    const value=label.trim();
    if(value)this.db.prepare('INSERT INTO aliases VALUES(?,?,?) ON CONFLICT(world,poi_id) DO UPDATE SET label=excluded.label').run(world,poiId,value);
    else this.db.prepare('DELETE FROM aliases WHERE world=? AND poi_id=?').run(world,poiId);
  }
  view(world,settings) {
    const snapshot=this.latest(world);
    return {...project(snapshot,this.relations(world),{...settings,aliases:Object.fromEntries(this.db.prepare('SELECT poi_id,label FROM aliases WHERE world=?').all(world).map(r=>[r.poi_id,r.label])),comparison:chronology(this.latest(world,1),snapshot)}),revision:this.revision(world)};
  }
  deleteWorld(world){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.db.prepare('DELETE FROM relation_edits WHERE old_id IN (SELECT id FROM relations WHERE world=?) OR new_id IN (SELECT id FROM relations WHERE world=?)').run(world,world);
      this.db.prepare('DELETE FROM worlds WHERE id=?').run(world);
      const bindings=this.get('saveBindings',[]);if(Array.isArray(bindings))this.set('saveBindings',bindings.filter(b=>b?.worldId!==world));
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  }
  close(){this.db.close();}
}

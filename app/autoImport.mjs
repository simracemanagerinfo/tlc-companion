import {normalizeSnapshot} from './core.mjs';
/** Auto-load without inventing world identity. Only the exact previously bound
 * path or byte-identical latest snapshot can reuse a timeline; other files
 * become independent timelines until the owner explicitly relates them. */
export function autoTarget(store,file,raw){
  const snapshot=normalizeSnapshot(raw);
  const known=store.worlds();
  const valid=new Set(known.map(w=>w.id));
  const bindings=store.get('saveBindings',[]);
  const bound=Array.isArray(bindings)?bindings.find(b=>b?.file===file&&valid.has(b.worldId)):null;
  if(bound)return bound.worldId;
  const exact=known.find(w=>store.latest(w.id)?.contentHash===snapshot.contentHash);
  return exact?.id??null;
}
export function rememberSave(store,file,worldId){
  const prior=store.get('saveBindings',[]);
  const valid=new Set(store.worlds().map(w=>w.id));
  const rest=Array.isArray(prior)?prior.filter(b=>typeof b?.file==='string'&&b.file!==file&&valid.has(b.worldId)):[];
  store.set('saveBindings',[{file,worldId},...rest].slice(0,200));
}

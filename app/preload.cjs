const {contextBridge,ipcRenderer}=require('electron');
const invoke=(name,...args)=>ipcRenderer.invoke('tlc:'+name,...args);
contextBridge.exposeInMainWorld('tlc',Object.freeze({
  state:()=>invoke('state'), setSettings:v=>invoke('settings',v), selectWorld:id=>invoke('world',id),
  pickSave:()=>invoke('pick'), discover:()=>invoke('discover'), chooseSave:id=>invoke('choose',id),
  autoImport:()=>invoke('auto-import'), importSave:(v)=>invoke('import',v), demo:()=>invoke('demo'), annotate:v=>invoke('annotate',v), rename:(key,label,ref)=>invoke('rename',key,label,ref),
  remove:(id,ref)=>invoke('remove',id,ref), undo:(id,ref)=>invoke('undo',id,ref), amend:(id,v)=>invoke('amend',id,v),
  selectDecoder:()=>invoke('decoder'), clearDecoder:()=>invoke('decoder-clear'), pickWatchkeeper:()=>invoke('watchkeeper-pick'), forgetWatchkeeper:()=>invoke('watchkeeper-forget'), stopWatch:()=>invoke('watch-stop'),
  deleteWorld:()=>invoke('delete-world'), refresh:()=>invoke('refresh'),
  plannerList:()=>invoke('planner-list'), plannerSave:project=>invoke('planner-save',project), plannerDelete:id=>invoke('planner-delete',id),
  onChanged:(fn)=>{const listener=()=>fn();ipcRenderer.on('tlc:changed',listener);return()=>ipcRenderer.removeListener('tlc:changed',listener);}
}));

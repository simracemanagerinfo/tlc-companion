const {contextBridge,ipcRenderer}=require('electron');
const invoke=(name,...args)=>ipcRenderer.invoke('tlc:'+name,...args);
contextBridge.exposeInMainWorld('tlc',Object.freeze({
  state:()=>invoke('state'), setSettings:v=>invoke('settings',v), selectWorld:id=>invoke('world',id),
  pickSave:()=>invoke('pick'), discover:()=>invoke('discover'), chooseSave:id=>invoke('choose',id),
  importSave:(v)=>invoke('import',v), demo:()=>invoke('demo'), annotate:v=>invoke('annotate',v), rename:(key,label)=>invoke('rename',key,label),
  remove:id=>invoke('remove',id), undo:id=>invoke('undo',id), amend:(id,v)=>invoke('amend',id,v),
  selectDecoder:()=>invoke('decoder'), clearDecoder:()=>invoke('decoder-clear'), stopWatch:()=>invoke('watch-stop'),
  deleteWorld:()=>invoke('delete-world'), refresh:()=>invoke('refresh'),
  onChanged:(fn)=>{const listener=()=>fn();ipcRenderer.on('tlc:changed',listener);return()=>ipcRenderer.removeListener('tlc:changed',listener);}
}));

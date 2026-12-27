/** CI smoke result; no source IDs, paths, game data or logs. Never overwrite. */
import {writeFileSync} from 'node:fs';
import path from 'node:path';
const phases=new Set(['entry','test_path','waiting_ready','ready','database','window','registered','loaded','ipc_state',
  'parser_imported','auto_imported','demo_clicked','rows_rendered','detail_rendered','auto_import_rendered','watchkeeper_rendered_and_forgotten','planner_rendered_persisted']);
export function writeSmokeMarker(file,status,phase){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.json'||
    !['PASS','FAIL'].includes(status)||!phases.has(phase))throw new Error('marker_invalid');
 writeFileSync(file,JSON.stringify({status,phase})+'\n',{encoding:'utf8',flag:'wx'});
}

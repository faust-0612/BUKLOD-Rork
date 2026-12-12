import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {composeGenesisCutover} from './compose-genesis-coordinated-cutover.mjs';
export async function composeOpenDiscipleshipCutover(phase){
 const original=await composeGenesisCutover(phase);
 if(!original.endsWith('COMMIT;\n')||original.match(/^COMMIT;$/gm)?.length!==1)throw Error('Exact coordinated transaction boundary changed');
 const acl=await readFile(new URL('./genesis_open_discipleship_cutover_candidate.sql',import.meta.url),'utf8');
 return original.slice(0,-'COMMIT;\n'.length)+
   "SELECT set_config('buklod.open_discipleship_phase','"+phase+"',true);\n"+
   "SELECT set_config('buklod.open_discipleship_receipt',:'genesis_receipt',true) IS NOT NULL AS receipt_bound;\n"+
   acl+'\nCOMMIT;\n';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 composeOpenDiscipleshipCutover(process.argv[2]).then(sql=>process.stdout.write(sql)).catch(()=>{console.error('Coordinated Open Discipleship composition rejected');process.exitCode=1;});
}

import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const load=name=>readFile(new URL('./'+name,import.meta.url),'utf8');
const modes=new Set(['prepare','enable','rollback']);
export function unwrapReviewedTransaction(sql) {
 const lines=sql.trimEnd().split('\n');
 const first=lines.findIndex(line=>/^\s*begin;\s*$/i.test(line));
 if(first<0||!/^\s*commit;\s*$/i.test(lines.at(-1))||
    lines.slice(first+1,-1).some(line=>/^\s*(?:begin;|commit;|rollback;)\s*$/i.test(line))){
   throw Error('Reviewed transaction wrapper changed');
 }
 return [...lines.slice(0,first),...lines.slice(first+1,-1)].join('\n');
}
export async function composeGenesisCutover(phase,read=load) {
 if(!modes.has(phase))throw Error('Unknown Genesis cutover phase');
 const pack=["BEGIN;","SET LOCAL lock_timeout = '2s';","SET LOCAL statement_timeout = '25s';"];
 if(phase==='prepare'){
  const [switchboard,wall,journal]=await Promise.all([
   read('genesis_coordinated_cutover_switchboard_candidate.sql'),
   read('genesis_wall_v8_promotion_candidate.sql'),
   read('genesis_mission_journal_member_grant_candidate.sql')
  ]);
  pack.push(switchboard,unwrapReviewedTransaction(wall),journal);
 }
 if(phase!=='enable'){
  const transition=phase==='prepare'?'activate-canonical':'restore-standby';
  pack.push("SET LOCAL buklod.saliksik_r4_cutover = '"+transition+"';",
    unwrapReviewedTransaction(await read('saliksik_r4_canonical_cutover_candidate.sql')));
 }
 // These are psql literal substitutions, not SQL interpolation or env values.
 // All authentic evidence is passed by an independently verified operator.
 pack.push("SELECT private.buklod_genesis_switchboard_v1('"+phase+"', :'genesis_receipt'::jsonb, "+
   (phase==='prepare'?'null':":'genesis_observed'::jsonb")+") AS genesis_release_phase;","COMMIT;");
 return pack.join('\n')+'\n';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 composeGenesisCutover(process.argv[2]).then(sql=>process.stdout.write(sql)).catch(()=>{
  console.error('Genesis cutover SQL generation rejected');
  process.exitCode=1;
 });
}

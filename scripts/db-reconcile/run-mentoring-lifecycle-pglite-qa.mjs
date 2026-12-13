import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Isolated pinned package directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();
const files=['tests/fixtures/mentoring-lifecycle-pglite-fixture.sql',...['commitment','timed_sessions','assessment_verification','assessment_gate','finalization_worker','publication_queue','photo_worker','session_entry'].map(n=>'scripts/db-reconcile/mentoring_'+n+'_candidate.sql'),'tests/fixtures/mentoring-lifecycle-pglite-assertions.sql'];
try{
 console.log('ISOLATED_POSTGRES_VERSION',(await db.query('show server_version')).rows[0].server_version);
 for(const path of files){
  console.log('EXECUTING',path);
  try{await db.exec(await readFile(path,'utf8'));}
  catch(error){
   // All data in this runner is synthetic; report the exact phase and SQLSTATE.
   console.error('MENTORING_LIFECYCLE_SQL_FAILURE',JSON.stringify({path,code:error?.code||null,message:error?.message||String(error),detail:error?.detail||null,where:error?.where||null,position:error?.position||null}));
   throw error;
  }
  console.log('SQL_PHASE_PASS',path);
 }
 console.log('MENTORING_PGLITE_LIFECYCLE_PASS');
 console.log('Synthetic dependencies; session/evidence/receipt/queue integration only. No BP/QMP ledger credit, real grading, live photo, actual Wall publisher or production migration.');
}finally{await db.close();}

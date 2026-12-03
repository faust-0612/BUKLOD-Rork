import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Isolated pinned package directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();
const files=['tests/fixtures/mentoring-lifecycle-pglite-fixture.sql','tests/fixtures/mentoring-finance-pglite-fixture.sql',...['commitment','timed_sessions','assessment_verification','session_reward_consumer','accountability','activity_share','extended_reward_consumer'].map(n=>'scripts/db-reconcile/mentoring_'+n+'_candidate.sql'),'tests/fixtures/mentoring-finance-pglite-assertions.sql','scripts/db-reconcile/mentoring_reward_dispatch_candidate.sql','scripts/db-reconcile/mentoring_integrity_hold_candidate.sql','tests/fixtures/mentoring-integrity-hold-pglite-assertions.sql','scripts/db-reconcile/mentoring_progressive_integrity_candidate.sql','tests/fixtures/mentoring-progressive-integrity-pglite-assertions.sql','scripts/db-reconcile/mentoring_integrity_case_management_candidate.sql','tests/fixtures/mentoring-integrity-case-management-pglite-assertions.sql','scripts/db-reconcile/mentoring_reward_reversal_evidence_candidate.sql','tests/fixtures/mentoring-reward-reversal-evidence-pglite-assertions.sql','scripts/db-reconcile/mentoring_reward_reversal_claimed_candidate.sql','tests/fixtures/mentoring-reward-reversal-claimed-pglite-assertions.sql','scripts/db-reconcile/mentoring_reward_finance_queue_candidate.sql','tests/fixtures/mentoring-reward-finance-queue-pglite-assertions.sql','scripts/db-reconcile/mentoring_reward_finance_operator_candidate.sql','tests/fixtures/mentoring-reward-finance-operator-pglite-assertions.sql'];
try{
 console.log('ISOLATED_POSTGRES_VERSION',(await db.query('show server_version')).rows[0].server_version);
 for(const path of files){
  console.log('EXECUTING',path);
  try{await db.exec(await readFile(path,'utf8'));}
  catch(error){console.error('MENTORING_FINANCE_SQL_FAILURE',JSON.stringify({path,code:error?.code,message:error?.message,detail:error?.detail,where:error?.where,position:error?.position}));throw error;}
  console.log('SQL_PHASE_PASS',path);
 }
 console.log('MENTORING_PGLITE_FINANCE_PASS');
 console.log('Synthetic ledger fixture only; not actual production settlements or reversal approval.');
}finally{await db.close();}

import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// This module accepts a local package directory only; no DB URL, no network DB or real credentials.
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Set BUKLOD_PGLITE_PACKAGE_DIR to isolated pinned PGlite install');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();
const files=['tests/fixtures/mentoring-assessment-pglite-fixture.sql','scripts/db-reconcile/mentoring_assessment_gate_candidate.sql','tests/fixtures/mentoring-assessment-pglite-assertions.sql'];
try{
 const version=await db.query('show server_version');
 console.log('ISOLATED_POSTGRES_VERSION',version.rows[0].server_version);
 for(const path of files){
  console.log('EXECUTING',path);
  await db.exec(await readFile(path,'utf8'));
 }
 console.log('MENTORING_PGLITE_ASSESSMENT_FIXTURE_PASS');
 console.log('SCOPE: real PostgreSQL engine, synthetic dependencies, assessment receipt/ACL/upsert only; NOT full Supabase or RC approval.');
}finally{await db.close();}

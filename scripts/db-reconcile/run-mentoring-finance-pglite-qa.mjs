import {files} from './mentoring-finance-fixtures.mjs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Isolated pinned package directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();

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

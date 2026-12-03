import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const files=[['20261124005500_abaka_continuing_doctrine_rewards.sql',['buklod_abc_doctrinal_answers','buklod_abc_doctrine_quiz_attempts','buklod_abc_doctrine_reflection_hashes']],['20261124020500_abaka_doctrine_admin_authoring.sql',['buklod_abc_doctrine_publication_audit']]];
test('ABAKA private answer, attempt, reflection and audit tables are RPC-only',()=>{
 for(const [file,tables] of files){
  const sql=readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8');
  for(const table of tables){
   assert.ok(sql.includes('alter table private.'+table+' enable row level security;'));
   assert.ok(sql.includes('revoke all on private.'+table+' from public,anon,authenticated,service_role;'));
  }
 }
});

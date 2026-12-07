import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Both isolated PR and exact Android export run the same five original executable suites',()=>{
 for(const p of ['.github/workflows/connect-offline-r2-native-export-20261206.yml','.github/workflows/connect-standalone-alert-sync-qa.yml']){
  const s=read(p);
  assert.match(s,/jest@29\.7\.0/);
  assert.match(s,/--config scripts\/connect-qa\/jest.config.cjs/);
  for(const name of ['connectTextOutbox','connectSendReceipt','connectChatWindow','connectThreadLibrary','connectReadSync'])assert.ok(s.includes('__tests__/'+name+'.test.ts'));
  assert.doesNotMatch(s,/passWithNoTests|continue-on-error/);
 }
 assert.match(read('.github/workflows/connect-offline-r2-native-export-20261206.yml'),/for variant in original optimized/);
 assert.match(read('.github/workflows/connect-offline-r2-native-export-20261206.yml'),/npx expo export --platform android/);
});
test('Test-only harness cannot access production or alter app dependencies',async()=>{
 const cfg=require('../scripts/connect-qa/jest.config.cjs');
 assert.equal(cfg.testEnvironment,'node');
 const {supabase}=require('../scripts/connect-qa/supabase-mock.cjs');
 assert.throws(()=>supabase.rpc(),/Live Supabase access is forbidden/);
 const store=require('../scripts/connect-qa/async-storage-mock.cjs');
 await store.setItem('a','one');await store.setItem('b','two');
 assert.deepEqual(await store.multiGet(['a','missing']),[['a','one'],['missing',null]]);
 await store.clear();assert.deepEqual(await store.getAllKeys(),[]);
 assert.match(read('scripts/test-pending-client-reconciliation-20261027.cjs'),/backgroundColor: gc/);
});

test('current applied migration contracts replace only the missing historical draft fixture',()=>{
 const s=read('__tests__/connectChatWindow.test.ts');
 for(const migration of ['20261027130045_connect_scope_readers_member_gated_v1.sql','20261027130103_connect_scope_messages_page_keyset_v2.sql','20261027130113_connect_direct_messages_page_keyset_v2.sql'])assert.ok(s.includes(migration));
 assert.match(read('scripts/connect-qa/typescript-transform.cjs'),/filename\.replace/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {usesScopedMainPolicy,runtimePolicyMissing} from '../src/lib/buklodPackageRuntimePolicy.ts';
test('only production MAIN Android uses scoped cutoff',()=>{
 const main='org.mzbministry.buklod';
 assert.equal(usesScopedMainPolicy('android',main,'production'),true);
 for(const pkg of [undefined,main+'.classroom',main+'.connect',main+'.staging','unknown']) assert.equal(usesScopedMainPolicy('android',pkg,'production'),false);
 for(const platform of ['web','ios']) assert.equal(usesScopedMainPolicy(platform,main,'production'),false);
 assert.equal(usesScopedMainPolicy('android',main,'staging'),false);
});
test('fallback only for missing RPC, not permission or network errors',()=>{
 for(const code of ['PGRST202','42883']) assert.equal(runtimePolicyMissing({code}),true);
 for(const code of ['42501','57014','PGRST301']) assert.equal(runtimePolicyMissing({code}),false);
 assert.equal(runtimePolicyMissing(null),false);
});
test('candidate keeps existing shared policy untouched and disabled',()=>{
 const sql=readFileSync(new URL('../scripts/db-reconcile/main_package_runtime_policy_candidate.sql',import.meta.url),'utf8');
 assert.match(sql,/values\('org\.mzbministry\.buklod',false,'2\.0\.6'/);
 assert.doesNotMatch(sql,/update\s+public\.app_runtime_config/i);
 assert.match(sql,/auth\.uid\(\) is null/);
 assert.match(sql,/not bypass and/);
});

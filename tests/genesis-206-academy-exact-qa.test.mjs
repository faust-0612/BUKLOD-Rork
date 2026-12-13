import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../.github/workflows/genesis-206-final-reconciliation-qa.yml',import.meta.url),'utf8');
test('exact integrated Genesis QA runs after Academy source and provides no publishing path',()=>{
  for(const path of [
    'supabase/functions/buklod-academy-paper-v1/**',
    'supabase/functions/buklod-academy-verify-paper-v1/**',
    'supabase/functions/_shared/academy-paper-verification.mjs',
    'supabase/tests/academy_paper*security.sql',
    'tests/buklod-academy-paper-*.test.mjs',
    'public/verify-academy-certificate.*',
  ]) assert.ok(source.includes("- '"+path+"'"),path);
  assert.match(source,/integration\/genesis-206-final-activation-20261203/);
  assert.match(source,/--consolidated-qa/);
  assert.match(source,/tests\/buklod-academy-\*\.test\.mjs/);
  assert.doesNotMatch(source,/eas(?:-cli(?:@\S+)?)?\s+(?:deploy|update|submit|build)\s+|supabase\s+functions\s+deploy/i);
  assert.doesNotMatch(source,/\bworkflow_dispatch\b|\bpull_request_target\b/);
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const y=readFileSync(new URL('../.github/workflows/genesis-abaka-standby-auth-qa.yml',import.meta.url),'utf8');
test('main credential verification cannot start the draft scheduler or deploy anything',()=>{
 assert.match(y,/^on: workflow_dispatch$/m);
 assert.match(y,/^permissions: \{\}$/m);
 assert.match(y,/github\.ref == 'refs\/heads\/main'/);
 assert.match(y,/ABAKA_EXTERNAL_SCHEDULE_ENABLED != 'true'/);
 assert.match(y,/environment: abaka-draft-worker/);
 assert.match(y,/method: 'HEAD', redirect: 'error'/);
 assert.match(y,/reply\.status !== 204 \|\| reply\.headers\.get\('x-buklod-abaka-auth'\) !== 'standby-v1'/);
 assert.doesNotMatch(y,/method: 'POST'|checkout@|pg_net|contents: write|eas (update|deploy)|supabase (db|functions)/);
});

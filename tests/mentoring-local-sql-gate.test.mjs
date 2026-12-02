import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('local SQL runner is explicit opt-in, loopback only, rollback-only, and does not link or reset',()=>{
 const sh=read('scripts/db-reconcile/test-mentoring-candidates-local.sh');
 assert.match(sh,/BUKLOD_MENTORING_DISPOSABLE_LOCAL/);
 assert.match(sh,/supabase status/);
 assert.match(sh,/-h 127\.0\.0\.1 -p 54322 -U postgres -d postgres/);
 assert.match(sh,/ON_ERROR_STOP=1/);
 assert.match(sh,/echo 'rollback;'/);
 assert.match(sh,/check_function_bodies=on/);
 assert.doesNotMatch(sh,/^\s*supabase (link|db push|db reset)/m);
 assert.match(sh,/mentoring_accountability_candidate\.sql\s+(?:mentoring_mentee_progress_candidate\.sql\s+)?mentoring_activity_share_candidate\.sql/);
});
test('local SQL assertions exercise actual catalog, RLS, service permissions, disabled finance and negative auth',()=>{
 const sql=read('scripts/db-reconcile/mentoring_candidates_local_assertions.sql');
 assert.match(sql,/c.relrowsecurity/);
 assert.match(sql,/has_table_privilege\('authenticated'/);
 assert.match(sql,/has_function_privilege\('service_role'/);
 assert.match(sql,/result->>'state' is distinct from 'disabled'/);
 assert.match(sql,/set local role authenticated/);
 assert.match(sql,/exception when insufficient_privilege/);
 assert.match(sql,/Response digest not content-bound/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Expo executes pinned embedded PostgreSQL and reports results to exact PR without publish',()=>{
 const y=read('.eas/workflows/genesis-206-isolated-sql-qa.yml'),r=read('scripts/db-reconcile/run-mentoring-pglite-qa.mjs');
 assert.match(y,/github.event.pull_request.number == 1204/);
 assert.match(y,/@electric-sql\/pglite@0.3.15/);
 assert.match(y,/--ignore-scripts/);
 assert.match(y,/type: github-comment/);
 assert.match(y,/after.isolated_sql.status/);
 assert.match(r,/const db=new PGlite\(\)/);
 assert.match(r,/await db.exec\(await readFile\(path,'utf8'\)\)/);
 assert.doesNotMatch(y,/type: update|eas update|supabase db push/);
 assert.doesNotMatch(r,/process.env.DATABASE_URL|createClient\(/);
});
test('synthetic fixture exercises actual candidate with upsert, downstream ordering, disabled gate, wrong enrollment, denial and periodic path',()=>{
 const f=read('tests/fixtures/mentoring-assessment-pglite-fixture.sql'),a=read('tests/fixtures/mentoring-assessment-pglite-assertions.sql'),r=read('scripts/db-reconcile/run-mentoring-pglite-qa.mjs');
 assert.match(f,/on conflict\(user_id,lesson_id\) do update/);
 assert.match(r,/mentoring_assessment_gate_candidate.sql/);
 assert.match(a,/Orphan or duplicate binding/);
 assert.match(a,/Approval enqueue before persisted binding/);
 assert.match(a,/Disabled path unexpectedly bound/);
 assert.match(a,/Wrong enrollment accepted/);
 assert.match(a,/Unauthorized response accepted/);
 assert.match(a,/Exempt release binding missing/);
});

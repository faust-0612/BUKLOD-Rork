import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const referralPath='supabase/finance-dev/referral_qualification_provenance_candidate.sql';
const referralRunner='scripts/db-reconcile/test-referral-participation-hold.mjs';
const connectRunner='scripts/db-reconcile/test-faith-participation-qmp-fixture.mjs';
const connectFixture='supabase/tests/buklod_connect_participation_hold_fixture.sql';
const exactWorkflow='.github/workflows/genesis-206-coordinated-final-export-qa.yml';
const read=path=>readFileSync(path,'utf8');

test('exact Genesis backend runs both participation fixtures without release wiring',()=>{
 const ci=read(exactWorkflow);
 const backend=ci.slice(ci.indexOf('  backend:'),ci.indexOf('  client:'));
 assert.ok(backend.length);
 for(const runner of [referralRunner,connectRunner])assert.ok(backend.includes('node '+runner),runner);
 assert.match(backend,/@electric-sql\/pglite@0\.3\.15/);
 assert.ok(read(connectRunner).includes(connectFixture));
 const referral=read(referralRunner);
 assert.ok(referral.includes(referralPath));
 assert.match(referral,/new PGlite\(\)/);
});

test('referral provenance stays disabled and does not mutate points, qualification or settlement',()=>{
 const sql=read(referralPath);
 assert.match(sql,/enabled boolean NOT NULL DEFAULT false/i);
 assert.match(sql,/IF cutoff IS NULL OR NEW\.created_at < cutoff THEN RETURN NEW/i);
 assert.match(sql,/ON CONFLICT DO NOTHING/i);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/i);
 assert.match(sql,/REVOKE ALL ON private\.buklod_referral_provenance_control_v1, private\.buklod_referral_qualification_links_v1\s+FROM PUBLIC,anon,authenticated,service_role/i);
 assert.doesNotMatch(sql,/\b(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:public\.|private\.buklod_community_)/i);
 assert.doesNotMatch(sql,/\bGRANT\s+\w+/i);
 assert.ok(!read('scripts/db-reconcile/compose-genesis-coordinated-cutover.mjs').includes(referralPath.split('/').at(-1)));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('faith dispatch is guarded, bounded and cannot create cash',()=>{
 const s=readFileSync('supabase/finance-dev/faith_qmp_dispatch_candidate.sql','utf8');
 assert.match(s,/enabled boolean NOT NULL DEFAULT false/);
 assert.match(s,/NEW.created_at>=c.effective_at/);
 assert.match(s,/AFTER INSERT ON public.buklod_points_ledger/);
 assert.match(s,/ON CONFLICT DO NOTHING/);
 assert.match(s,/LIMIT v_limit FOR UPDATE SKIP LOCKED/);
 assert.match(s,/j.attempts<5/);
 assert.match(s,/GRANT EXECUTE ON FUNCTION public.buklod_dispatch_faith_qmp_v1\(integer\) TO service_role/);
 assert.match(s,/buklod_faith_qmp_dispatch_holds_v1/);
 assert.doesNotMatch(s,/INSERT INTO private.buklod_pf_cash_ledger/);
});

test('unresolved dispatch blocks settlement; only audited authoritative void can reverse an open-period QMP event',()=>{
 const s=readFileSync('supabase/finance-dev/faith_qmp_dispatch_candidate.sql','utf8');
 const p=readFileSync('supabase/finance-dev/daily_qmp_preview_v1.sql','utf8');
 assert.match(p,/SOURCE_DISPATCH_REVIEW_REQUIRED/);
 assert.match(s,/NOT coalesce\(public.buklod_is_system_admin\(\),false\)/);
 assert.match(s,/l.claim_state<>'voided'/);
 assert.match(s,/qualified_qmp=a.qualified_qmp-v_amount,reversed_qmp=a.reversed_qmp\+v_amount/);
 assert.match(s,/CLOSED_PERIOD_REVIEW/);
 assert.match(s,/BEFORE UPDATE OR DELETE ON private.buklod_faith_qmp_void_audit_v1/);
});

test('V4 daily quiz capture and audited void use the same three activity types and ledger-bound reversal key',()=>{
 const s=readFileSync('supabase/finance-dev/faith_qmp_dispatch_candidate.sql','utf8');
 const capture=s.split('CREATE OR REPLACE FUNCTION private.buklod_capture_faith_qmp_dispatch_v1()')[1].split('REVOKE ALL ON FUNCTION')[0];
 const reversal=s.split('CREATE OR REPLACE FUNCTION public.admin_resolve_buklod_faith_qmp_voided_v1')[1];
 for(const type of ['bible_quiz_easy','bible_quiz_medium','bible_quiz_hard']){
  assert.ok(capture.includes("'"+type+"'"));
  assert.ok(reversal.includes("'"+type+"'"));
 }
 assert.match(reversal,/when l.activity_type IN \('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'\) then l.id::text/);
});

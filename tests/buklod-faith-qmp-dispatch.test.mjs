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

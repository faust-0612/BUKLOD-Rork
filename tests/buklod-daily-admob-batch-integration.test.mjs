import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('full-date worker remains opt-in, rejects timezone mismatch, and keeps legacy writer path',()=>{
 const edge=read('supabase/functions/buklod-admob-revenue-preview-sync/index.ts');
 assert.match(edge,/BUKLOD_DAILY_QMP_BATCH_PREVIEW_ENABLED'\) === 'true'/);
 assert.match(edge,/if \(batchEnabled\)[\s\S]+buildDailyReportCoverage\(report, appId, periodKey, reportDate, timeZone\)/);
 assert.match(edge,/p_observed_at:observedAt.toISOString\(\)/);
 assert.match(edge,/previousKey/);
 assert.match(edge,/buklod_write_admob_daily_preview_v2/);
 assert.match(edge,/cash_credited:false/);
});
test('daily estimates use immutable latest report evidence, not stale date cache',()=>{
 const batch=read('supabase/finance-dev/admob_full_date_batch_candidate.sql');
 const preview=read('supabase/finance-dev/daily_qmp_preview_v1.sql');
 assert.match(batch,/PRIMARY KEY\(period_key,observed_at\)/);
 assert.match(batch,/BEFORE UPDATE OR DELETE/);
 assert.match(batch,/Conflicting report replay/);
 assert.match(batch,/IF v_missing=0 THEN/);
 assert.match(batch,/p.status='OPEN' FOR UPDATE/);
 assert.match(batch,/pg_advisory_xact_lock\(6149/);
 assert.match(batch,/REVOKE ALL ON FUNCTION public.buklod_write_admob_report_batch_v1[^;]+FROM PUBLIC,anon,authenticated/);
 assert.match(preview,/buklod_latest_admob_report_days_v1\(p_period_key\)/);
 assert.match(preview,/r.earnings_micros is null/);
 assert.doesNotMatch(preview,/join private.buklod_admob_daily_preview_v1/);
});

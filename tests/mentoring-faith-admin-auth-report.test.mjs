import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('candidate global report requires active system admin; reports only existing canonical activity sources',()=>{
 const sql=read('scripts/db-reconcile/mentoring_admin_faith_monthly_candidate.sql');
 assert.match(sql,/auth.uid\(\) is null or not coalesce\(public.buklod_is_system_admin\(\),false\)/);
 assert.match(sql,/revoke all on function.*from public,anon,authenticated/);
 assert.match(sql,/Asia\/Manila/);
 assert.match(sql,/buklod_foundation_protected_principals/);
 assert.match(sql,/dense_rank\(\)/);
 assert.match(sql,/legacy_mentor_report/);
 assert.match(sql,/'unavailable',jsonb_build_array/);
 assert.doesNotMatch(sql,/insert into|delete from|update public\./i);
});
test('admin monthly report is loaded on demand and rejects stale account results',()=>{
 const ui=read('src/components/BuklodAdminFaithMonthlyReport.tsx');
 assert.match(ui,/current\?\.id!==user\.id/);
 assert.match(ui,/if\(n!==seq\.current\)return/);
 assert.match(ui,/data\?\.recognition_only!==true/);
 assert.match(ui,/Monthly report backend is not yet available/);
 assert.match(read('src/app/admin/index.tsx'),/<BuklodAdminFaithMonthlyReport \/>/);
});

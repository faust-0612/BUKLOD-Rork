-- Disposable lab only. Bind actor identity to the authenticated session, never a caller GUC.
do $$ begin if current_database() <> 'finance1' or to_regclass('private.fixture_members') is null then raise exception 'Wrong lab';end if;end $$;
create role lab_admin login in role authenticated;
create role lab_member login in role authenticated;
alter role lab_admin password :'adminpassword';
alter role lab_member password :'memberpassword';
create or replace function auth.uid() returns uuid language sql stable as $$
select case session_user when 'lab_admin' then '00000000-0000-4000-8000-000000000004'::uuid
when 'lab_member' then '00000000-0000-4000-8000-000000000001'::uuid end
$$;
update private.buklod_mentoring_finance_operator_cutover_v1 set enabled=true where singleton;
create table private.lab_case as select session_id,mentor_id,bp_ledger_id,qmp_event_id
 from private.buklod_timed_reward_outbox_v1 where state='credited' and mentee_id is null order by source_key limit 1;
create table private.lab_share as select * from private.buklod_mentoring_extended_receipts_v1 where source_kind='daily_bible';
insert into public.buklod_user_points_balances select mentor_id,400,100,now() from private.lab_share;
update private.buklod_community_settlement_periods set status='OPEN';
update public.buklod_points_ledger set claim_state='pending' where id in
 (select bp_ledger_id from private.lab_case union all select bp_ledger_id from private.lab_share);
create table private.lab_snapshot as select (select jsonb_agg(to_jsonb(l) order by id) from public.buklod_points_ledger l
 where id not in(select bp_ledger_id from private.lab_case union all select bp_ledger_id from private.lab_share)) history,
 qualified_qmp,reversed_qmp from private.buklod_community_qmp_accounts where user_id=(select mentor_id from private.lab_share);

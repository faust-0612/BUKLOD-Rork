begin read only;
do $$
declare h jsonb; s private.lab_snapshot; q private.buklod_community_qmp_accounts;
begin
 select * into strict s from private.lab_snapshot;
 select * into strict q from private.buklod_community_qmp_accounts where user_id=(select mentor_id from private.lab_share);
 select jsonb_agg(to_jsonb(l) order by id) into h from public.buklod_points_ledger l
 where id not in(select bp_ledger_id from private.lab_case union all select bp_ledger_id from private.lab_share);
 if h is null or h is distinct from s.history then raise exception 'History mismatch';end if;
 if (select count(*) from private.buklod_mentoring_reward_reversals_v1)<>1
 or (select count(*) from private.buklod_mentoring_share_reversal_receipts_v1)<>1
 or not exists(select from private.buklod_mentoring_reward_reversals_v1 r join private.lab_case c
 on c.bp_ledger_id=r.original_bp_ledger_id and c.qmp_event_id=r.qmp_event_id
 where r.actor_id='00000000-0000-4000-8000-000000000004' and r.reversed_bp=50 and r.reversed_qmp=12)
 or not exists(select from private.buklod_mentoring_share_reversal_receipts_v1 r join private.lab_share c
 on c.bp_ledger_id=r.original_bp_ledger_id and c.qmp_event_id=r.qmp_event_id and c.source_key=r.source_key
 where r.actor_id='00000000-0000-4000-8000-000000000004' and r.bp=2 and r.qmp=2)
 or (select count(*) from public.buklod_points_ledger where claim_state='voided' and id in
 (select bp_ledger_id from private.lab_case union all select bp_ledger_id from private.lab_share))<>2
 or s.qualified_qmp-q.qualified_qmp<>14 or q.reversed_qmp-s.reversed_qmp<>14
 or not exists(select from public.buklod_user_points_balances where available_points=100 and lifetime_points=400)
 then raise exception 'Accounting mismatch';end if;
end $$;
select jsonb_build_object('scope','offline-postgresql17-scram-fixture','production',false,
 'case',jsonb_build_array(r.reversed_bp,r.reversed_qmp,r.bp_disposition),
 'extended',jsonb_build_array(e.bp,e.qmp,e.disposition),'untouchedLedgerRows',jsonb_array_length(s.history),
 'historySha256',encode(sha256(convert_to(s.history::text,'utf8')),'hex'),
 'qmpBefore',s.qualified_qmp,'qmpAfter',q.qualified_qmp,'reversedBefore',s.reversed_qmp,'reversedAfter',q.reversed_qmp,
 'available',jsonb_build_array(100,b.available_points),'lifetime',jsonb_build_array(400,b.lifetime_points),
 'historyAfter',(select encode(sha256(convert_to(jsonb_agg(to_jsonb(l) order by id)::text,'utf8')),'hex') from public.buklod_points_ledger l
 where id not in(select bp_ledger_id from private.lab_case union all select bp_ledger_id from private.lab_share)),
 'caseAt',r.created_at,'extendedAt',e.recorded_at,'readAt',statement_timestamp())
 from private.lab_snapshot s cross join private.buklod_mentoring_reward_reversals_v1 r
 cross join private.buklod_mentoring_share_reversal_receipts_v1 e
 cross join private.buklod_community_qmp_accounts q cross join public.buklod_user_points_balances b
 where q.user_id=(select mentor_id from private.lab_share) and b.user_id=q.user_id;
rollback;

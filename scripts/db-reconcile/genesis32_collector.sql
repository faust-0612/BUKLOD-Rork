-- Diagnostic counts only. Never sufficient to authorize a release.
create function private.genesis32_collect() returns jsonb
language sql stable security invoker set search_path=pg_catalog
as $collect$
select jsonb_build_object(
 'at',floor(extract(epoch from statement_timestamp())*1000)::bigint,
 'project','yhanxndaqbmuzbdqlblu',
 'financeEnabled',(select enabled from private.buklod_mentoring_finance_operator_cutover_v1 where singleton),
 'financeHolds',(select count(*) from private.buklod_mentoring_reversal_finance_holds_v1),
 'pendingReviews',(select count(*) from private.buklod_mentoring_reward_review_v1),
 'decidedReversals',(select count(*) from private.buklod_mentoring_reward_reversals_v1 r
   join private.buklod_mentoring_integrity_cases_v1 i on i.id=r.case_id
   where r.actor_id is not null and i.decided_by is not null and i.decided_at<=r.created_at),
 'extendedCredits',(select count(*) from private.buklod_mentoring_extended_receipts_v1),
 'matchedShareReversals',(select count(*) from private.buklod_mentoring_extended_receipts_v1 e
   join private.buklod_mentoring_share_reversal_receipts_v1 r using(source_key)
   where r.actor_id is not null and r.recorded_at>=e.credited_at
   and r.original_bp_ledger_id is not distinct from e.bp_ledger_id
   and r.qmp_event_id is not distinct from e.qmp_event_id
   and (e.bp_ledger_id is not null or e.qmp_event_id is not null)),
 'accountReports',count(*),
 'explicitBuild32Reports',count(*) filter(where native_build::text='32'),
 'pendingTransitions',(select count(*) from private.genesis32_steps where completed_at is null)
) from private.buklod_client_version_registry_r1
where runtime_version='2.0.6-genesis-production-rc' and lower(platform)='android'
and update_channel='production'
$collect$;
revoke all on function private.genesis32_collect() from public,anon,authenticated,service_role;
do $guard$
begin
 if exists(select from pg_proc where oid='private.genesis32_collect()'::regprocedure
   and (prosecdef or provolatile<>'s' or proconfig is distinct from array['search_path=pg_catalog']
   or has_function_privilege('anon',oid,'execute')
   or has_function_privilege('authenticated',oid,'execute')
   or has_function_privilege('service_role',oid,'execute')))
 then raise exception 'Unsafe collector permissions'; end if;
 perform private.genesis32_collect();
end $guard$;

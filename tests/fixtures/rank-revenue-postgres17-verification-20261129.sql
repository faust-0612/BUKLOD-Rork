-- Rank ledger security, replay and revenue preview behavior in disposable database.
do $test$ begin
 if (select count(*) from private.buklod_rank_bonus_catalog_v1)<>40 or exists(select 1 from private.buklod_rank_bonus_catalog_v1 where enabled) then raise exception 'Catalog must start disabled';end if;
 if (select enabled from private.buklod_rank_bonus_scheduler_v1) then raise exception 'Scheduler must start disabled';end if;
 perform private.buklod_rank_bonus_tick_v1();
 if exists(select 1 from public.buklod_rank_bonus_ledger_v1) or exists(select 1 from private.fixture_notifications) then raise exception 'Disabled scheduler made changes';end if;
 if has_function_privilege('anon','public.buklod_begin_rank_bonus_ad_v1(uuid,text)','EXECUTE') or has_function_privilege('authenticated','public.buklod_redeem_rank_bonus_verified_v1(uuid,text,timestamptz)','EXECUTE') or has_function_privilege('authenticated','private.buklod_rank_bonus_sync_v1(uuid)','EXECUTE') then raise exception 'Internal rank RPC exposed';end if;
 if not has_function_privilege('service_role','public.buklod_redeem_rank_bonus_verified_v1(uuid,text,timestamptz)','EXECUTE') then raise exception 'Worker grant missing';end if;
end $test$;
-- Enable two cosmetic entries only inside fictional test database.
update private.buklod_rank_bonus_catalog_v1 set enabled=true where required_rank_order<=2;
do $test$ begin
 if private.buklod_rank_bonus_sync_batch_v1(100)<>2 then raise exception 'Verified rank eligibility mismatch';end if;
 if private.buklod_rank_bonus_sync_batch_v1(100)<>0 then raise exception 'Duplicate rank reward';end if;
 if exists(select 1 from public.buklod_rank_bonus_ledger_v1 where user_id<>'00000000-0000-0000-0000-000000000001') then raise exception 'Baseline, official or unverified reward minted';end if;
end $test$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $test$ begin
 if (select count(*) from public.buklod_rank_bonus_ledger_v1)<>0 then raise exception 'Cross account rank leak';end if;
 if (public.get_my_buklod_revenue_balances_v1()->>'available_minor')::bigint is distinct from 999 then raise exception 'Other account balance mismatch';end if;
 begin perform public.get_buklod_cluster_revenue_preview_v1('00000000-0000-0000-0000-000000000010');raise exception 'Cross scope allowed';exception when raise_exception then if sqlerrm<>'Active scope membership required' then raise;end if;end;
end $test$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $test$ declare j jsonb; begin
 if (select count(*) from public.buklod_rank_bonus_ledger_v1)<>2 then raise exception 'Own rank collection missing';end if;
 j:=public.get_my_buklod_revenue_balances_v1();
 if j->>'status'<>'RECONCILED' or (j->>'available_minor')::bigint is distinct from 2400 then raise exception 'Wallet parity failed';end if;
 j:=public.get_buklod_cluster_revenue_preview_v1('00000000-0000-0000-0000-000000000010');
 if j->>'status'<>'PRELIMINARY_ONLY' or (j->>'estimated_cluster_minor')::bigint is distinct from 750 or j->>'withdrawable'<>'false' then raise exception 'Cluster estimate mismatch: %',j;end if;
end $test$;
reset role;
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $test$ declare s uuid; begin
 s:=public.buklod_begin_rank_bonus_ad_v1('00000000-0000-0000-0000-000000000001','rank-frame-01');
 if public.buklod_redeem_rank_bonus_verified_v1(s,'abcdef1234567890',now()+interval '1 day') is distinct from false then raise exception 'Future callback accepted';end if;
 if public.buklod_redeem_rank_bonus_verified_v1(s,'abcdef1234567890',now()) is distinct from true then raise exception 'Verified redemption failed';end if;
 if public.buklod_redeem_rank_bonus_verified_v1(s,'ABCDEF1234567890',now()) is distinct from true then raise exception 'Idempotent retry failed';end if;
 if public.buklod_redeem_rank_bonus_verified_v1(s,'1111111111111111',now()) is distinct from false then raise exception 'Consumed session reused';end if;
end $test$;
reset role;
do $test$ begin
 if (select count(*) from private.buklod_rank_bonus_ad_events_v1)<>1 or (select count(*) from public.buklod_rank_bonus_ledger_v1 where redeemed_at is not null)<>1 then raise exception 'Replay changed award cardinality';end if;
 if (select count(*) from private.buklod_pf_cash_ledger)<>3 then raise exception 'Cash ledger mutated';end if;
end $test$;
-- Unknown movements must not be attributed to an invented source.
insert into private.buklod_pf_cash_ledger(person_id,bucket,entry_type,direction,amount_centavos,created_at) values('00000000-0000-0000-0000-000000000001','AVAILABLE','UNKNOWN','CREDIT',100,now());
update private.buklod_community_admob_estimate_snapshots set observed_at=now()-interval '4 hours';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $test$ begin
 if public.get_my_buklod_revenue_balances_v1()->>'status' is distinct from 'UNRECONCILED' then raise exception 'Unknown wallet movement incorrectly attributed';end if;
 if public.get_buklod_cluster_revenue_preview_v1('00000000-0000-0000-0000-000000000010')->>'status' is distinct from 'UNAVAILABLE' then raise exception 'Stale revenue accepted';end if;
end $test$;
reset role;
select 'RANK_REDEMPTION_REVENUE_ISOLATED_QA_PASS' as verdict;

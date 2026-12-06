begin;
do $test$
declare a record; e record; before_bp jsonb; before_qmp jsonb; result jsonb; initial_count bigint; scans int:=0;
begin
 select jsonb_agg(to_jsonb(l) order by l.id) into before_bp from public.buklod_points_ledger l;
 select jsonb_agg(to_jsonb(q) order by q.id) into before_qmp from private.buklod_community_qmp_events q;
 update private.buklod_mentoring_dispatch_cutover_v1 set enabled=false;
 if private.buklod_scan_mentoring_share_invalidations_v1(1)->>'status'<>'disabled' then raise exception 'STANDBY_BYPASS';end if;
 update private.buklod_mentoring_dispatch_cutover_v1 set enabled=true;
 for e in select * from private.buklod_mentoring_extended_receipts_v1 where source_kind in ('devotional','abc_growth_lesson') loop
  select x.* into strict a from private.buklod_mentoring_activity_attribution_v1 x join public.buklod_points_ledger l on l.id=e.source_id and l.user_id=x.mentee_id where x.activity=e.source_kind and x.mentor_id=e.mentor_id;
  if e.source_kind='devotional' then update public.devotional_reward_submissions set status='rejected' where id=a.source_id;
  else update public.buklod_abc_growth_progress set completed_at=null where user_id=a.mentee_id and lesson_id=a.canonical_item;end if;
 end loop;
 select count(*) into initial_count from private.buklod_mentoring_reward_review_v1 where source_kind in ('daily_bible','devotional','abc_growth_lesson');
 for i in 1..4 loop
  result:=private.buklod_scan_mentoring_share_invalidations_v1(1);
  if (result->>'checked')::int>1 then raise exception 'SCAN_BUDGET_EXCEEDED';end if;
  scans:=scans+(result->>'new_reviews')::int;
 end loop;
 if scans<>2 or (select count(*) from private.buklod_mentoring_reward_review_v1 where source_kind in ('daily_bible','devotional','abc_growth_lesson'))<>initial_count+2 then raise exception 'INVALIDATION_DISCOVERY_FAILED';end if;
 if (select completed_passes from private.buklod_mentoring_share_scan_state_v1 where singleton)<>1 then raise exception 'SCAN_CYCLE_FAILED';end if;
 result:=private.buklod_scan_mentoring_share_invalidations_v1(100);
 if (result->>'new_reviews')::int<>0 then raise exception 'REVIEW_DUPLICATED';end if;
 if before_bp is distinct from (select jsonb_agg(to_jsonb(l) order by l.id) from public.buklod_points_ledger l)
 or before_qmp is distinct from (select jsonb_agg(to_jsonb(q) order by q.id) from private.buklod_community_qmp_events q)
 or exists(select 1 from private.buklod_mentoring_share_reversal_receipts_v1) then raise exception 'DETECTION_MUTATED_FINANCE';end if;
 if has_function_privilege('authenticated','private.buklod_scan_mentoring_share_invalidations_v1(integer)','execute')
 or has_function_privilege('service_role','private.buklod_scan_mentoring_share_invalidations_v1(integer)','execute')
 or has_table_privilege('authenticated','private.buklod_mentoring_share_scan_state_v1','select')
 then raise exception 'SCAN_ACL_BYPASS';end if;
end $test$;
rollback;

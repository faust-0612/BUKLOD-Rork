-- Read-only aggregate diagnostics; exact key linkage is a LOWER BOUND, not proof of missing qualification.
-- No individual user IDs, source keys, weights, or reward amounts are returned.
-- Run as authorized database operator, never expose as a member RPC.
with bp as (
 select user_id,activity_type,source_key
 from public.buklod_points_ledger
 where points>0 and created_at>=now()-interval '30 days'
), q as (
 select distinct user_id,source_event_key
 from private.buklod_community_qmp_events
 where created_at>=now()-interval '30 days'
)
select bp.activity_type,count(*) as positive_bp_rows,
 count(q.source_event_key) as exact_source_key_matches,
 count(*)-count(q.source_event_key) as requires_adapter_reconciliation
from bp left join q on q.user_id=bp.user_id and q.source_event_key=bp.source_key
group by bp.activity_type order by bp.activity_type;

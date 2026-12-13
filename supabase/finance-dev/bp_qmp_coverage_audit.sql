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

-- Scope attendance: canonical key alone is not evidence. Aggregate current source coverage.
select count(*) as attendance_bp_receipts,
 count(*) filter(where exists(select 1 from public.attendance_records r where r.user_id=l.user_id and r.event_id=l.source_id and r.status in ('present','late'))) as matching_member_records,
 count(*) filter(where exists(select 1 from public.attendance_person_records r join public.attendance_people p on p.id=r.person_id where p.buklod_user_id=l.user_id and r.event_id=l.source_id and r.status in ('present','late'))) as matching_linked_person_records
from public.buklod_points_ledger l where l.activity_type='scope_attendance' and l.direction='credit' and l.created_at>=now()-interval '30 days';

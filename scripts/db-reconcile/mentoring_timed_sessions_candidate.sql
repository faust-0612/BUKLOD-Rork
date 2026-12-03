-- DEV-only candidate. Install commitment candidate first, then this file in isolated test DB.
-- No changes to legacy reports, assessment authorization, point ledgers or public Wall.
begin;
create table private.buklod_mentor_timed_sessions_v1 (
 id uuid primary key default gen_random_uuid(),
 mentor_id uuid not null references auth.users(id),
 scope_id uuid not null references public.buklod_scopes(id),
 lesson_kind text not null check (lesson_kind in ('canonical','release')),
 lesson_id uuid not null,
 lesson_version text not null,
 request_id uuid not null,
 venue text not null check(length(venue) between 4 and 200),
 started_at timestamptz not null default clock_timestamp(),
 ended_at timestamptz,
 state text not null default 'active' check(state in ('active','ended_pending_evidence','cancelled')),
 join_code uuid not null default gen_random_uuid(),
 summary text,
 mentor_checkpoint_at timestamptz,
 evidence_path text unique,
 evidence_submitted_at timestamptz,
 unique(mentor_id,request_id),
 check(ended_at is null or ended_at>=started_at),
 check(state<>'ended_pending_evidence' or (ended_at is not null and ended_at-started_at>=interval '20 minutes'))
);
create table private.buklod_mentor_timed_attendees_v1 (
 session_id uuid not null references private.buklod_mentor_timed_sessions_v1(id),
 user_id uuid not null references auth.users(id),
 checked_in_at timestamptz,
 checkpoint_at timestamptz,
 attendance_confirmed_at timestamptz,
 primary key(session_id,user_id),
 check(attendance_confirmed_at is null or (checked_in_at is not null and attendance_confirmed_at>=checked_in_at))
);
create index buklod_timed_attendee_lookup_v1 on private.buklod_mentor_timed_attendees_v1(user_id,session_id);
create index buklod_timed_mentor_lookup_v1 on private.buklod_mentor_timed_sessions_v1(mentor_id,state);
alter table private.buklod_mentor_timed_sessions_v1 enable row level security;
alter table private.buklod_mentor_timed_attendees_v1 enable row level security;
revoke all on private.buklod_mentor_timed_sessions_v1,private.buklod_mentor_timed_attendees_v1 from public,anon,authenticated;
-- All start requests lock the same actor namespace, ordered by UUID.
-- A user cannot participate in multiple active sessions even in different roles.
create function private.buklod_timed_lock_users_v1(p_users uuid[])
returns void language plpgsql set search_path='' as $$
declare u uuid;
begin
 for u in select distinct x from unnest(p_users) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('buklod:mentor-timed:user:'||u::text,0));
 end loop;
end; $$;
revoke all on function private.buklod_timed_lock_users_v1(uuid[]) from public,anon,authenticated;

create function private.buklod_timed_next_start_v1(p_user uuid)
returns timestamptz language plpgsql stable set search_path='' as $$
declare row record; last_end timestamptz; pair_count int:=0;
begin
 for row in
  select s.started_at,s.ended_at from private.buklod_mentor_timed_sessions_v1 s
  join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id
  where a.user_id=p_user and s.state='ended_pending_evidence' and a.attendance_confirmed_at is not null
  order by s.started_at,s.id
 loop
  if last_end is null or row.started_at>=last_end+interval '24 hours' then pair_count:=1;
  else pair_count:=2;
  end if;
  last_end:=row.ended_at;
 end loop;
 return case when last_end is null then null when pair_count=2 then last_end+interval '24 hours' else last_end+interval '1 hour' end;
end; $$;
revoke all on function private.buklod_timed_next_start_v1(uuid) from public,anon,authenticated;

-- Deterministic curriculum snapshot; no reliance on optional content_hash alone.
create function private.buklod_timed_lesson_version_v1(p_kind text,p_lesson_id uuid)
returns text language plpgsql stable set search_path='' as $version$
declare snapshot jsonb;
begin
 if p_kind='canonical' then
  select jsonb_build_array(l.id,l.content,l.reflection_question,l.assignment_prompt,l.scripture_reference,l.generated_questions_fil,l.generated_questions_en,l.content_hash,l.questions_locked) into snapshot
  from public.learning_lessons l where l.id=p_lesson_id;
 elsif p_kind='release' then
  select jsonb_build_array(r.id,r.content_fil,r.content_en,r.reflection_question_fil,r.reflection_question_en,r.assignment_prompt_fil,r.assignment_prompt_en,r.scripture_reference,r.generated_questions_fil,r.generated_questions_en,r.questions_locked) into snapshot
  from public.mentoring_lesson_releases r where r.id=p_lesson_id;
 end if;
 return case when snapshot is null then null else encode(sha256(convert_to(snapshot::text,'UTF8')),'hex') end;
end; $version$;
revoke all on function private.buklod_timed_lesson_version_v1(text,uuid) from public,anon,authenticated;

create function public.buklod_start_timed_mentoring_v1(p_scope_id uuid,p_kind text,p_lesson_id uuid,p_roster uuid[],p_venue text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); roster uuid[]; u uuid; s private.buklod_mentor_timed_sessions_v1;
 version text; stage integer; track uuid; lesson_no integer; ts timestamptz; next_start timestamptz;
begin
 if not exists(select 1 from private.buklod_mentoring_entry_cutover_v1 where singleton and enabled) then
  raise exception 'New mentoring sessions are not yet enabled' using errcode='55000';
 end if;
 if actor is null or p_request_id is null or p_lesson_id is null or p_kind is null or p_kind not in ('canonical','release') then
  raise exception 'Invalid request' using errcode='22023';
 end if;
 if not exists(select 1 from public.buklod_scopes sc where sc.id=p_scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE')
 or not public.buklod_user_is_active_scope_member(p_scope_id,actor)
 or not coalesce(public.has_capability(actor,'mentor'),false)
 or not exists(select 1 from public.buklod_scope_role_assignments ra where ra.scope_id=p_scope_id and ra.user_id=actor and ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN'))
 or public.buklod_is_system_admin()
 or exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=actor and pp.protected)
 then raise exception 'Authorized active Cluster mentor required' using errcode='42501'; end if;
 if not exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=actor and c.scope_id=p_scope_id and c.agreement_version='20261202.v1')
 then raise exception 'Accept commitment first' using errcode='42501'; end if;
 if coalesce(cardinality(p_roster),0)=0 or actor=any(p_roster) or array_position(p_roster,null) is not null or length(trim(coalesce(p_venue,''))) not between 4 and 200
 then raise exception 'Valid roster and venue required' using errcode='22023'; end if;
 select array_agg(distinct x order by x) into roster from unnest(p_roster) x;
 if cardinality(roster)<>cardinality(p_roster) then raise exception 'Duplicate roster entry'; end if;
 perform private.buklod_timed_lock_users_v1(array_append(roster,actor));
 select * into s from private.buklod_mentor_timed_sessions_v1 where mentor_id=actor and request_id=p_request_id;
 if found then
  if s.scope_id<>p_scope_id or s.lesson_kind<>p_kind or s.lesson_id<>p_lesson_id or s.venue<>trim(p_venue)
  or roster is distinct from (select array_agg(a.user_id order by a.user_id) from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id)
  then raise exception 'Request ID reused with different details'; end if;
  return jsonb_build_object('session_id',s.id,'join_code',s.join_code,'started_at',s.started_at,'state',s.state);
 end if;
 if exists(select 1 from private.buklod_mentor_timed_sessions_v1 q where q.state='active' and
 (q.mentor_id=any(array_append(roster,actor)) or exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=q.id and a.user_id=any(array_append(roster,actor)))))
 then raise exception 'Overlapping active mentoring session'; end if;
 if p_kind='canonical' then
  select private.buklod_timed_lesson_version_v1('canonical',l.id),t.stage_code::integer,l.track_id,l.lesson_number into version,stage,track,lesson_no
  from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id where l.id=p_lesson_id and t.status='published' and l.content_ready=true and t.stage_code::text in ('101','102','103','104','105');
  if version is null or not exists(select 1 from public.member_lesson_attempts a where a.user_id=actor and a.lesson_id=p_lesson_id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
  then raise exception 'Mentor must have passed the exact official lesson'; end if;
 else
  select private.buklod_timed_lesson_version_v1('release',r.id),r.stage_code into version,stage from public.mentoring_lesson_releases r where r.id=p_lesson_id and r.status='published' and r.stage_code in (106,107) and r.release_date<=(now() at time zone 'Asia/Manila')::date;
  if version is null or not exists(select 1 from public.mentoring_release_submissions a where a.user_id=actor and a.release_id=p_lesson_id and a.status='approved')
  then raise exception 'Mentor must have passed the exact official release'; end if;
 end if;
 ts:=clock_timestamp();
 foreach u in array roster loop
  if not public.buklod_user_is_active_scope_member(p_scope_id,u)
  or not exists(select 1 from public.profiles p where p.id=u and p.is_active=true)
  or not exists(select 1 from public.mentor_assignments ma where ma.mentor_id=actor and ma.disciple_id=u and ma.is_active)
  or not exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=u and c.scope_id=p_scope_id and c.agreement_version='20261202.v1')
  or not coalesce((public.buklod_formation_evaluate_stage_access(u,stage)->>'access_allowed')::boolean,false)
  then raise exception 'One or more learners are not eligible assigned Cluster members' using errcode='42501'; end if;
  if p_kind='canonical' then
   if exists(select 1 from public.member_lesson_attempts a where a.user_id=u and a.lesson_id=p_lesson_id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
   or exists(select 1 from public.learning_lessons l where l.track_id=track and l.is_required=true and l.lesson_number<lesson_no and not exists(select 1 from public.member_lesson_attempts a where a.lesson_id=l.id and a.user_id=u and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null))
   then raise exception 'Learner has passed this lesson or must finish prerequisites'; end if;
  else
   if not exists(select 1 from public.mentoring_release_recipients rr where rr.user_id=u and rr.release_id=p_lesson_id)
   or exists(select 1 from public.mentoring_release_submissions a where a.user_id=u and a.release_id=p_lesson_id and a.status='approved')
   then raise exception 'Learner not eligible for this release'; end if;
  end if;
  next_start:=private.buklod_timed_next_start_v1(u);
  if next_start is not null and ts<next_start then raise exception 'A learner must complete the required lesson interval' using detail=next_start::text; end if;
 end loop;
 insert into private.buklod_mentor_timed_sessions_v1(mentor_id,scope_id,lesson_kind,lesson_id,lesson_version,request_id,venue,started_at)
 values(actor,p_scope_id,p_kind,p_lesson_id,version,p_request_id,trim(p_venue),ts) returning * into s;
 insert into private.buklod_mentor_timed_attendees_v1(session_id,user_id) select s.id,x from unnest(roster) x;
 return jsonb_build_object('session_id',s.id,'join_code',s.join_code,'started_at',s.started_at,'state',s.state);
end; $$;
revoke all on function public.buklod_start_timed_mentoring_v1(uuid,text,uuid,uuid[],text,uuid) from public,anon,authenticated;
grant execute on function public.buklod_start_timed_mentoring_v1(uuid,text,uuid,uuid[],text,uuid) to authenticated;

create function public.buklod_timed_mentee_check_in_v1(p_session_id uuid,p_join_code uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; ts timestamptz;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.state<>'active' or s.join_code is distinct from p_join_code or s.mentor_id=actor or not public.buklod_user_is_active_scope_member(s.scope_id,actor)
 or not exists(select 1 from public.mentor_assignments ma where ma.mentor_id=s.mentor_id and ma.disciple_id=actor and ma.is_active)
 then raise exception 'Check-in unavailable' using errcode='42501'; end if;
 update private.buklod_mentor_timed_attendees_v1 set checked_in_at=coalesce(checked_in_at,clock_timestamp()) where session_id=s.id and user_id=actor returning checked_in_at into ts;
 if not found then raise exception 'Not on roster' using errcode='42501'; end if;
 return jsonb_build_object('session_id',s.id,'checked_in_at',ts);
end; $$;
revoke all on function public.buklod_timed_mentee_check_in_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_timed_mentee_check_in_v1(uuid,uuid) to authenticated;

-- Independent midpoint acknowledgment by the mentor and each attending learner.
-- This is an activity signal, not proof of physical presence; no location collection.
create function public.buklod_timed_mentoring_checkpoint_v1(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $checkpoint$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; recorded timestamptz;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.state<>'active' or not coalesce(public.buklod_user_is_active_scope_member(s.scope_id,actor),false) then raise exception 'Active own session required' using errcode='42501'; end if;
 if s.mentor_id=actor then
  if not coalesce(public.has_capability(actor,'mentor'),false) or clock_timestamp()<s.started_at+interval '10 minutes' then raise exception 'Mentor checkpoint opens after 10 minutes'; end if;
  update private.buklod_mentor_timed_sessions_v1 set mentor_checkpoint_at=coalesce(mentor_checkpoint_at,clock_timestamp()) where id=s.id returning mentor_checkpoint_at into recorded;
 else
  update private.buklod_mentor_timed_attendees_v1 set checkpoint_at=coalesce(checkpoint_at,clock_timestamp())
  where session_id=s.id and user_id=actor and checked_in_at is not null and clock_timestamp()>=checked_in_at+interval '10 minutes'
  and exists(select 1 from public.mentor_assignments m where m.mentor_id=s.mentor_id and m.disciple_id=actor and m.is_active)
  returning checkpoint_at into recorded;
  if not found then raise exception 'Independent checkpoint opens 10 minutes after your own check-in'; end if;
 end if;
 return jsonb_build_object('session_id',s.id,'checkpoint_at',recorded);
end; $checkpoint$;
revoke all on function public.buklod_timed_mentoring_checkpoint_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_timed_mentoring_checkpoint_v1(uuid) to authenticated;

create function public.buklod_timed_mentee_attendance_v1(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; ts timestamptz;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.state<>'active' or s.mentor_id=actor or not public.buklod_user_is_active_scope_member(s.scope_id,actor)
 then raise exception 'Attendance unavailable' using errcode='42501'; end if;
 update private.buklod_mentor_timed_attendees_v1 set attendance_confirmed_at=coalesce(attendance_confirmed_at,clock_timestamp())
 where session_id=s.id and user_id=actor and checked_in_at is not null and checkpoint_at>=checked_in_at+interval '10 minutes' and clock_timestamp()>=greatest(checked_in_at+interval '20 minutes',checkpoint_at+interval '5 minutes')
 returning attendance_confirmed_at into ts;
 if not found then raise exception 'Require independent midpoint checkpoint and 20 minutes of individual attendance'; end if;
 return jsonb_build_object('session_id',s.id,'attendance_confirmed_at',ts);
end; $$;
revoke all on function public.buklod_timed_mentee_attendance_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_timed_mentee_attendance_v1(uuid) to authenticated;

create function public.buklod_end_timed_mentoring_v1(p_session_id uuid,p_summary text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; ts timestamptz;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id and mentor_id=actor for update;
 if not found then raise exception 'Session unavailable' using errcode='42501'; end if;
 if s.state='ended_pending_evidence' then return jsonb_build_object('session_id',s.id,'ended_at',s.ended_at,'deadline',s.ended_at+interval '48 hours','state',s.state); end if;
 if s.state<>'active' or not public.buklod_user_is_active_scope_member(s.scope_id,actor) or not coalesce(public.has_capability(actor,'mentor'),false) then raise exception 'Session unavailable'; end if;
 ts:=clock_timestamp();
 if ts<s.started_at+interval '20 minutes' or s.mentor_checkpoint_at is null or s.mentor_checkpoint_at<s.started_at+interval '10 minutes' or ts<s.mentor_checkpoint_at+interval '5 minutes' or length(trim(coalesce(p_summary,''))) not between 20 and 2000
 or not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.attendance_confirmed_at is not null)
 then raise exception 'Require 20 minutes, independent attendance and teaching summary'; end if;
 update private.buklod_mentor_timed_sessions_v1 set state='ended_pending_evidence',ended_at=ts,summary=trim(p_summary) where id=s.id;
 return jsonb_build_object('session_id',s.id,'ended_at',ts,'deadline',ts+interval '48 hours','state','ended_pending_evidence');
end; $$;
revoke all on function public.buklod_end_timed_mentoring_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.buklod_end_timed_mentoring_v1(uuid,text) to authenticated;

create function public.buklod_cancel_timed_mentoring_v1(p_session_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 update private.buklod_mentor_timed_sessions_v1 set state='cancelled',ended_at=clock_timestamp()
 where id=p_session_id and mentor_id=auth.uid() and state='active';
 if not found then raise exception 'Active owned session required' using errcode='42501'; end if;
end; $$;
revoke all on function public.buklod_cancel_timed_mentoring_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_cancel_timed_mentoring_v1(uuid) to authenticated;

-- The existing evidence bucket is private, 5 MiB, image-only. Never expose it on Wall.
-- Policy helper is actor-bound; no raw private table grants to authenticated users.
create function public.buklod_timed_evidence_upload_allowed_v1(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null
 and array_length(storage.foldername(p_path),1)=2
 and (storage.foldername(p_path))[1]=auth.uid()::text
 and lower(storage.extension(p_path)) in ('jpg','jpeg','png','webp')
 and exists(select 1 from private.buklod_mentor_timed_sessions_v1 s
 where s.id::text=(storage.foldername(p_path))[2] and s.mentor_id=auth.uid()
 and s.state='ended_pending_evidence' and s.evidence_path is null
 and public.buklod_user_is_active_scope_member(s.scope_id,auth.uid())
 and public.has_capability(auth.uid(),'mentor'));
$$;
revoke all on function public.buklod_timed_evidence_upload_allowed_v1(text) from public,anon,authenticated;
grant execute on function public.buklod_timed_evidence_upload_allowed_v1(text) to authenticated;
create policy "Timed mentoring photo upload own ended session v1" on storage.objects
for insert to authenticated with check(bucket_id='buklod-mentoring-evidence' and public.buklod_timed_evidence_upload_allowed_v1(name));

create function public.buklod_attach_timed_mentoring_evidence_v1(p_session_id uuid,p_path text,p_consent boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1;
begin
 if actor is null or p_consent is distinct from true or p_path is null then raise exception 'Authentication and private evidence consent required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id and mentor_id=actor for update;
 if not found or s.state<>'ended_pending_evidence' or not public.buklod_user_is_active_scope_member(s.scope_id,actor) or not coalesce(public.has_capability(actor,'mentor'),false) then raise exception 'Session unavailable' using errcode='42501'; end if;
 if s.evidence_path is not null then
  if s.evidence_path is distinct from p_path then raise exception 'Evidence already attached; use authorized correction pathway'; end if;
  return jsonb_build_object('session_id',s.id,'evidence_submitted_at',s.evidence_submitted_at,'state','pending_validation');
 end if;
 if not coalesce(public.buklod_timed_evidence_upload_allowed_v1(p_path),false) or (storage.foldername(p_path))[2] is distinct from s.id::text
 or not exists(select 1 from storage.objects o where o.bucket_id='buklod-mentoring-evidence' and o.name=p_path)
 then raise exception 'Private uploaded evidence not found' using errcode='42501'; end if;
 update private.buklod_mentor_timed_sessions_v1 set evidence_path=p_path,evidence_submitted_at=clock_timestamp() where id=s.id returning * into s;
 return jsonb_build_object('session_id',s.id,'evidence_submitted_at',s.evidence_submitted_at,'state','pending_validation');
end; $$;
revoke all on function public.buklod_attach_timed_mentoring_evidence_v1(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.buklod_attach_timed_mentoring_evidence_v1(uuid,text,boolean) to authenticated;

-- Read-only role-specific recovery context; join code is returned only to owner.
create function public.buklod_my_timed_mentoring_context_v1(p_scope_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); can_teach boolean; lessons jsonb:='[]'::jsonb; learners jsonb:='[]'::jsonb; sessions jsonb;
begin
 if actor is null or not exists(select 1 from public.buklod_scopes sc where sc.id=p_scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE')
 or not public.buklod_user_is_active_scope_member(p_scope_id,actor) then
  raise exception 'Active Cluster membership required' using errcode='42501';
 end if;
 can_teach:=coalesce(public.has_capability(actor,'mentor'),false)
 and not public.buklod_is_system_admin()
 and not exists(select 1 from public.buklod_foundation_protected_principals pp where pp.user_id=actor and pp.protected)
 and exists(select 1 from public.buklod_scope_role_assignments ra where ra.scope_id=p_scope_id and ra.user_id=actor and ra.status='ACTIVE' and ra.role_key in ('ADMIN','CLUSTER_ADMIN'))
 and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=actor and c.scope_id=p_scope_id and c.agreement_version='20261202.v1');
 if can_teach then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.stage,q.title,q.id),'[]'::jsonb) into lessons from (
   select l.id,'canonical'::text kind,t.stage_code::integer stage,t.title||' · '||l.title title
   from public.learning_lessons l join public.learning_tracks t on t.id=l.track_id
   where t.status='published' and l.content_ready=true and t.stage_code::text in ('101','102','103','104','105')
   and exists(select 1 from public.member_lesson_attempts a where a.user_id=actor and a.lesson_id=l.id and a.review_status='approved' and a.is_active_attempt=true and a.reset_at is null)
   union all
   select r.id,'release',r.stage_code,r.title_fil from public.mentoring_lesson_releases r
   where r.status='published' and r.stage_code in (106,107) and r.release_date<=(now() at time zone 'Asia/Manila')::date
   and exists(select 1 from public.mentoring_release_submissions a where a.user_id=actor and a.release_id=r.id and a.status='approved')
  ) q;
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(p.full_name,''),'Member'),'next_start',private.buklod_timed_next_start_v1(p.id)) order by p.full_name,p.id),'[]'::jsonb) into learners
  from public.profiles p join public.mentor_assignments ma on ma.disciple_id=p.id and ma.mentor_id=actor and ma.is_active
  where p.is_active=true and p.id<>actor and public.buklod_user_is_active_scope_member(p_scope_id,p.id)
  and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=p.id and c.scope_id=p_scope_id and c.agreement_version='20261202.v1');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'role',case when q.mentor_id=actor then 'mentor' else 'mentee' end,
  'evidence_submitted_at',q.evidence_submitted_at,'lesson_title',q.title,'started_at',q.started_at,'ended_at',q.ended_at,'state',q.state,'join_code',case when q.mentor_id=actor and q.state='active' then q.join_code else null end,
  'checkpoint_at',case when q.mentor_id=actor then q.mentor_checkpoint_at else q.checkpoint_at end,'checked_in_at',q.checked_in_at,'attendance_confirmed_at',q.attendance_confirmed_at,
  'attendance_count',case when q.mentor_id=actor then q.attendance_count else null end,
  'deadline',case when q.state='ended_pending_evidence' then q.ended_at+interval '48 hours' else null end) order by q.started_at desc),'[]'::jsonb) into sessions
 from (
 select s.id,s.mentor_id,s.join_code,s.started_at,s.ended_at,s.state,s.evidence_submitted_at,s.mentor_checkpoint_at,
 coalesce(l.title,r.title_fil,'Official lesson') title,a.checked_in_at,a.checkpoint_at,a.attendance_confirmed_at,
 (select count(*) from private.buklod_mentor_timed_attendees_v1 ca where ca.session_id=s.id and ca.attendance_confirmed_at is not null) attendance_count
 from private.buklod_mentor_timed_sessions_v1 s
 left join private.buklod_mentor_timed_attendees_v1 a on a.session_id=s.id and a.user_id=actor
 left join public.learning_lessons l on s.lesson_kind='canonical' and l.id=s.lesson_id
 left join public.mentoring_lesson_releases r on s.lesson_kind='release' and r.id=s.lesson_id
 where s.scope_id=p_scope_id and (s.mentor_id=actor or a.user_id=actor)
 and (s.state='active' or (s.state='ended_pending_evidence' and s.ended_at>=now()-interval '7 days'))
 order by (s.state='active') desc,s.started_at desc limit 50
 ) q;
 return jsonb_build_object('can_teach',can_teach,'lessons',lessons,'learners',learners,'sessions',sessions);
end; $$;
revoke all on function public.buklod_my_timed_mentoring_context_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_timed_mentoring_context_v1(uuid) to authenticated;

-- No assessment unlock, evidence approval or financial award here. These must be integrated before cutover.
commit;

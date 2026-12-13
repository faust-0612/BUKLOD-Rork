-- DEV-only recognition intent. No public Wall writes or personal-author impersonation.
-- A separate authorized Cluster-identity publisher and public media pipeline must consume this queue.
begin;
create table private.buklod_mentoring_public_consent_v1(
 session_id uuid not null references private.buklod_mentor_timed_sessions_v1(id),
 user_id uuid not null references auth.users(id),
 allow_public boolean not null,
 allow_photo boolean not null,
 consent_revision integer not null default 1 check(consent_revision>=1),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(session_id,user_id),
 check(not allow_photo or allow_public)
);
create table private.buklod_mentoring_public_consent_audit_v1(
 id bigint generated always as identity primary key,
 session_id uuid not null references private.buklod_mentor_timed_sessions_v1(id),
 user_id uuid not null references auth.users(id),
 allow_public boolean not null,
 allow_photo boolean not null,
 recorded_at timestamptz not null default clock_timestamp()
);
create table private.buklod_mentoring_publication_queue_v1(
 session_id uuid primary key references private.buklod_mentor_timed_sessions_v1(id),
 source_key text not null unique,
 scope_id uuid not null references public.buklod_scopes(id),
 state text not null check(state in ('awaiting_consent','withheld','ready_for_identity_review')),
 photo_consented boolean not null default false,
 updated_at timestamptz not null default clock_timestamp(),
 -- The candidate never claims publication. The future publisher must add a canonical post receipt.
 check(source_key='verified_mentoring:'||session_id::text),
 check(not photo_consented or state='ready_for_identity_review')
);
alter table private.buklod_mentoring_public_consent_v1 enable row level security;
alter table private.buklod_mentoring_public_consent_audit_v1 enable row level security;
alter table private.buklod_mentoring_publication_queue_v1 enable row level security;
revoke all on private.buklod_mentoring_public_consent_v1,private.buklod_mentoring_public_consent_audit_v1,private.buklod_mentoring_publication_queue_v1 from public,anon,authenticated,service_role;
create function private.buklod_refresh_mentoring_publication_v1(p_session uuid)
returns text language plpgsql set search_path='' as $refresh$
declare s private.buklod_mentor_timed_sessions_v1; target_state text; photo_ok boolean:=false; n int; allowed int; declined int; photos int;
begin
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session for update;
 if not found or s.state<>'ended_pending_evidence' or not exists(select 1 from private.buklod_timed_verified_mentee_v1 v where v.session_id=s.id)
 or not exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id and e.evidence_path=s.evidence_path) then return 'not_verified'; end if;
 if not exists(select 1 from public.buklod_scopes sc where sc.id=s.scope_id and sc.scope_type='CLUSTER' and sc.status='ACTIVE') then return 'withheld'; end if;
 -- Include every actual independently confirmed attendee plus mentor. No names or photo URLs.
 with participants as (select s.mentor_id user_id union select a.user_id from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.attendance_confirmed_at is not null)
 select count(*)::int,count(*) filter(where c.allow_public)::int,count(*) filter(where c.allow_public=false)::int,count(*) filter(where c.allow_photo)::int
 into n,allowed,declined,photos from participants p left join private.buklod_mentoring_public_consent_v1 c on c.session_id=s.id and c.user_id=p.user_id;
 target_state:=case when declined>0 then 'withheld' when n>1 and allowed=n then 'ready_for_identity_review' else 'awaiting_consent' end;
 photo_ok:=target_state='ready_for_identity_review' and photos=n;
 -- One intent per verified session. Additional approvals or consent retries never duplicate it.
 insert into private.buklod_mentoring_publication_queue_v1(session_id,source_key,scope_id,state,photo_consented)
 values(s.id,'verified_mentoring:'||s.id::text,s.scope_id,target_state,photo_ok)
 on conflict(session_id) do update set state=excluded.state,photo_consented=excluded.photo_consented,updated_at=clock_timestamp();
 return target_state;
end; $refresh$;
revoke all on function private.buklod_refresh_mentoring_publication_v1(uuid) from public,anon,authenticated;
create function private.buklod_queue_verified_mentoring_publication_v1()
returns trigger language plpgsql security definer set search_path='' as $enqueue$
begin
 perform private.buklod_refresh_mentoring_publication_v1(new.session_id);
 return new;
end; $enqueue$;
revoke all on function private.buklod_queue_verified_mentoring_publication_v1() from public,anon,authenticated;
create trigger buklod_queue_verified_mentoring_publication_v1 after insert on private.buklod_timed_verified_mentee_v1
for each row execute function private.buklod_queue_verified_mentoring_publication_v1();
create function public.buklod_set_my_mentoring_public_consent_v1(p_session_id uuid,p_public boolean,p_photo boolean)
returns jsonb language plpgsql security definer set search_path='' as $consent$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; c private.buklod_mentoring_public_consent_v1; queue_state text;
begin
 if actor is null or p_public is null or p_photo is null or (p_photo and not p_public) then raise exception 'Valid independent consent required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id for update;
 if not found or s.state<>'ended_pending_evidence' or (s.mentor_id<>actor and not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.user_id=actor and a.attendance_confirmed_at is not null)) then raise exception 'Own attended session required' using errcode='42501'; end if;
 -- Withdrawal remains available even after leaving the Cluster.
 if p_public and not coalesce(public.buklod_user_is_active_scope_member(s.scope_id,actor),false) then raise exception 'Active membership required to grant public consent' using errcode='42501'; end if;
 select * into c from private.buklod_mentoring_public_consent_v1 where session_id=s.id and user_id=actor;
 if not found or c.allow_public is distinct from p_public or c.allow_photo is distinct from p_photo then
  insert into private.buklod_mentoring_public_consent_v1(session_id,user_id,allow_public,allow_photo) values(s.id,actor,p_public,p_photo)
  on conflict(session_id,user_id) do update set allow_public=excluded.allow_public,allow_photo=excluded.allow_photo,consent_revision=private.buklod_mentoring_public_consent_v1.consent_revision+1,recorded_at=clock_timestamp();
  insert into private.buklod_mentoring_public_consent_audit_v1(session_id,user_id,allow_public,allow_photo) values(s.id,actor,p_public,p_photo);
 end if;
 queue_state:=private.buklod_refresh_mentoring_publication_v1(s.id);
 return jsonb_build_object('allow_public',p_public,'allow_photo',p_photo,'queue_state',queue_state,'published',false);
end; $consent$;
revoke all on function public.buklod_set_my_mentoring_public_consent_v1(uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.buklod_set_my_mentoring_public_consent_v1(uuid,boolean,boolean) to authenticated;
create function public.buklod_my_mentoring_public_consent_v1(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $myconsent$
declare actor uuid:=auth.uid(); s private.buklod_mentor_timed_sessions_v1; c private.buklod_mentoring_public_consent_v1;
begin
 if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into s from private.buklod_mentor_timed_sessions_v1 where id=p_session_id;
 if not found or (s.mentor_id<>actor and not exists(select 1 from private.buklod_mentor_timed_attendees_v1 a where a.session_id=s.id and a.user_id=actor and a.attendance_confirmed_at is not null)) then raise exception 'Own attended session required' using errcode='42501'; end if;
 select * into c from private.buklod_mentoring_public_consent_v1 where session_id=s.id and user_id=actor;
 return jsonb_build_object('allow_public',c.allow_public,'allow_photo',c.allow_photo,'published',false);
end; $myconsent$;
revoke all on function public.buklod_my_mentoring_public_consent_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_mentoring_public_consent_v1(uuid) to authenticated;
-- Photo consent is not public-media approval. Never copy evidence_path into Wall media.
-- A future publisher must verify exact Cluster author, reward exclusion, separate approved
-- non-sensitive media, guardian permissions when applicable, consent and removal at publish time.
commit;

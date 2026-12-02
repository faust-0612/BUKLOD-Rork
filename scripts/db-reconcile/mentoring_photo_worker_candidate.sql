-- DEV candidate; no production activation or external photo disclosure.
-- Install after timed verification. All legacy evidence must be indexed before timed auto-attestation.
begin;
create table private.buklod_mentoring_photo_cutover_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.buklod_mentoring_photo_cutover_v1 values(true,false);
create table private.buklod_mentoring_photo_jobs_v1(
 path text primary key,
 kind text not null check(kind in ('legacy','timed')),
 session_id uuid not null,
 state text not null check(state in ('processing','retry','hashed','verified','review')),
 attempts integer not null check(attempts>=1),
 lease uuid not null,
 lease_until timestamptz not null,
 next_attempt_at timestamptz not null,
 byte_sha256 text check(byte_sha256 ~ '^[0-9a-f]{64}$'),
 perceptual_hash bit(64),
 reason text not null default 'PENDING',
 updated_at timestamptz not null default clock_timestamp(),
 check(state not in ('hashed','verified') or (byte_sha256 is not null and perceptual_hash is not null))
);
alter table private.buklod_mentoring_photo_cutover_v1 enable row level security;
alter table private.buklod_mentoring_photo_jobs_v1 enable row level security;
revoke all on private.buklod_mentoring_photo_cutover_v1,private.buklod_mentoring_photo_jobs_v1 from public,anon,authenticated,service_role;
create index buklod_mentoring_photo_hash_v1 on private.buklod_mentoring_photo_jobs_v1(byte_sha256) where byte_sha256 is not null;
-- One claim, server-derived storage path and lease, no client-provided object path.
create function public.buklod_claim_mentoring_photo_v1()
returns jsonb language plpgsql security definer set search_path='' as $claim$
declare r record; j private.buklod_mentoring_photo_jobs_v1;
begin
 if not exists(select 1 from private.buklod_mentoring_photo_cutover_v1 where singleton and enabled) then return jsonb_build_object('state','disabled'); end if;
 if not pg_try_advisory_xact_lock(hashtextextended('buklod:mentoring:photo-claim-v1',0)) then return jsonb_build_object('state','busy'); end if;
 with sources as (
 select e.photo_path path,'legacy'::text kind,e.session_id,e.submitted_at as source_at from private.buklod_r2_mentor_session_evidence e where e.photo_path is not null
 union all
 select s.evidence_path,'timed',s.id,s.evidence_submitted_at from private.buklod_mentor_timed_sessions_v1 s
 where s.state='ended_pending_evidence' and s.evidence_path is not null and s.evidence_submitted_at is not null
 and not exists(select 1 from private.buklod_timed_evidence_validation_v1 e where e.session_id=s.id)
 and not exists(select 1 from private.buklod_r2_mentor_session_evidence le where le.photo_path=s.evidence_path)
 )
 select c.* into r from sources c left join private.buklod_mentoring_photo_jobs_v1 p on p.path=c.path
 where (p.path is null or (p.state='retry' and p.next_attempt_at<=now() and p.attempts<8) or (p.state='processing' and p.lease_until<now() and p.attempts<8))
 and (c.kind='legacy' or not exists(select 1 from private.buklod_r2_mentor_session_evidence e where e.photo_path is not null and not exists(select 1 from private.buklod_mentoring_photo_jobs_v1 h where h.path=e.photo_path and h.kind='legacy' and h.state='hashed')))
 order by (c.kind='legacy') desc,c.source_at,c.path limit 1;
 if not found then return jsonb_build_object('state','no_work'); end if;
 insert into private.buklod_mentoring_photo_jobs_v1(path,kind,session_id,state,attempts,lease,lease_until,next_attempt_at)
 values(r.path,r.kind,r.session_id,'processing',1,gen_random_uuid(),clock_timestamp()+interval '2 minutes',clock_timestamp())
 on conflict(path) do update set state='processing',attempts=private.buklod_mentoring_photo_jobs_v1.attempts+1,lease=excluded.lease,lease_until=excluded.lease_until,updated_at=clock_timestamp()
 where private.buklod_mentoring_photo_jobs_v1.kind=excluded.kind and private.buklod_mentoring_photo_jobs_v1.session_id=excluded.session_id
 returning * into j;
 if j.path is null then return jsonb_build_object('state','review'); end if;
 return jsonb_build_object('state','claimed','path',j.path,'kind',j.kind,'session_id',j.session_id,'lease',j.lease);
end; $claim$;
revoke all on function public.buklod_claim_mentoring_photo_v1() from public,anon,authenticated;
grant execute on function public.buklod_claim_mentoring_photo_v1() to service_role;
-- The existing attestation endpoint must call this guard; no hash-only bypass.
create function private.buklod_mentoring_photo_attestation_allowed_v1(p_session uuid,p_path text,p_sha text,p_hash bit(64))
returns boolean language sql stable set search_path='' as $guard$
 select exists(select 1 from private.buklod_mentoring_photo_cutover_v1 where singleton and enabled)
 and exists(select 1 from private.buklod_mentoring_photo_jobs_v1 j where j.path=p_path and j.session_id=p_session and j.kind='timed' and j.state in ('hashed','verified') and j.byte_sha256=p_sha and j.perceptual_hash=p_hash)
 and not exists(select 1 from private.buklod_r2_mentor_session_evidence e where e.photo_path is not null and not exists(select 1 from private.buklod_mentoring_photo_jobs_v1 h where h.path=e.photo_path and h.kind='legacy' and h.state='hashed'))
 and not exists(select 1 from private.buklod_mentoring_photo_jobs_v1 j where j.path<>p_path and j.state in ('hashed','verified','review') and j.byte_sha256 is not null and (j.byte_sha256=p_sha or bit_count(j.perceptual_hash # p_hash)<=6));
$guard$;
revoke all on function private.buklod_mentoring_photo_attestation_allowed_v1(uuid,text,text,bit) from public,anon,authenticated,service_role;
create function public.buklod_finish_mentoring_photo_v1(p_path text,p_lease uuid,p_outcome text,p_sha text,p_hash bit(64))
returns jsonb language plpgsql security definer set search_path='' as $finish$
declare j private.buklod_mentoring_photo_jobs_v1; approved boolean;
begin
 if not exists(select 1 from private.buklod_mentoring_photo_cutover_v1 where singleton and enabled) then return jsonb_build_object('state','disabled'); end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:mentoring:photo-duplicate-v1',0));
 select * into j from private.buklod_mentoring_photo_jobs_v1 where path=p_path and lease=p_lease and state='processing' and lease_until>=clock_timestamp() for update;
 if not found then return jsonb_build_object('state','stale'); end if;
 if p_outcome not in ('hashed','retry','review') or p_outcome is null then raise exception 'Invalid worker outcome'; end if;
 if p_outcome='hashed' and (p_sha is null or p_sha !~ '^[0-9a-f]{64}$' or p_hash is null) then raise exception 'Valid photo fingerprint required'; end if;
 if p_outcome<>'hashed' then
  update private.buklod_mentoring_photo_jobs_v1 set state=case when p_outcome='review' or attempts>=8 then 'review' else 'retry' end,
  reason=case when p_outcome='review' then 'UNSUPPORTED_OR_UNCLEAR_IMAGE' when attempts>=8 then 'RETRY_EXHAUSTED' else 'DOWNLOAD_OR_DECODE_RETRY' end,
  next_attempt_at=clock_timestamp()+make_interval(secs=>least(3600,60*attempts)),updated_at=clock_timestamp()
  where path=j.path returning * into j;
  return jsonb_build_object('state',j.state);
 end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='buklod-mentoring-evidence' and o.name=j.path) then return jsonb_build_object('state','stale'); end if;
 if j.kind='legacy' then
  if not exists(select 1 from private.buklod_r2_mentor_session_evidence e where e.session_id=j.session_id and e.photo_path=j.path) then return jsonb_build_object('state','stale'); end if;
  update private.buklod_mentoring_photo_jobs_v1 set state='hashed',byte_sha256=p_sha,perceptual_hash=p_hash,reason='LEGACY_INDEXED',updated_at=clock_timestamp() where path=j.path;
  return jsonb_build_object('state','hashed');
 end if;
 if not exists(select 1 from private.buklod_mentor_timed_sessions_v1 s where s.id=j.session_id and s.evidence_path=j.path and s.state='ended_pending_evidence') then return jsonb_build_object('state','stale'); end if;
 update private.buklod_mentoring_photo_jobs_v1 set state='hashed',byte_sha256=p_sha,perceptual_hash=p_hash,reason='FINGERPRINT_READY',updated_at=clock_timestamp() where path=j.path;
 if not private.buklod_mentoring_photo_attestation_allowed_v1(j.session_id,j.path,p_sha,p_hash) then
  -- A legacy record could arrive after claim. Retry rather than approve with incomplete coverage.
  if exists(select 1 from private.buklod_r2_mentor_session_evidence e where e.photo_path is not null and not exists(select 1 from private.buklod_mentoring_photo_jobs_v1 h where h.path=e.photo_path and h.kind='legacy' and h.state='hashed')) then
   update private.buklod_mentoring_photo_jobs_v1 set state='retry',reason='LEGACY_INDEX_INCOMPLETE',next_attempt_at=clock_timestamp()+interval '5 minutes' where path=j.path;
   return jsonb_build_object('state','retry');
  end if;
  update private.buklod_mentoring_photo_jobs_v1 set state='review',reason='POSSIBLE_DUPLICATE',updated_at=clock_timestamp() where path=j.path;
  return jsonb_build_object('state','review');
 end if;
 approved:=public.buklod_attest_timed_evidence_v1(j.session_id,j.path,p_sha,p_hash,'jpeg-dhash-checkpoint-v1');
 update private.buklod_mentoring_photo_jobs_v1 set state=case when approved then 'verified' else 'review' end,reason=case when approved then 'CHECKPOINT_AND_FINGERPRINT_PASS' else 'ATTESTATION_REVIEW' end,updated_at=clock_timestamp() where path=j.path;
 return jsonb_build_object('state',case when approved then 'verified' else 'review' end);
end; $finish$;
revoke all on function public.buklod_finish_mentoring_photo_v1(text,uuid,text,text,bit) from public,anon,authenticated;
grant execute on function public.buklod_finish_mentoring_photo_v1(text,uuid,text,text,bit) to service_role;
-- A photo fingerprint does not establish physical presence or authenticate a scene.
-- Review/replacement, retention, trusted Edge deployment and scheduler are separate release gates.
commit;

-- DEV candidate. Apply only on isolated verified database after commitment candidate.
-- No existing assessment gate or reward policy is changed by this file.
begin;
create table private.buklod_mentoring_exemptions_v1(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id),
 scope_id uuid not null references public.buklod_scopes(id),
 case_id uuid unique references public.user_feedback(id),
 revision uuid not null default gen_random_uuid(),
 applicant_name text not null,
 ministry_role text not null check(length(ministry_role) between 2 and 120),
 ministry_name text not null check(length(ministry_name) between 2 and 200),
 ministry_location text not null check(length(ministry_location) between 2 and 200),
 years integer not null check(years between 0 and 100),
 purpose text not null check(length(purpose) between 15 and 1500),
 proof_path text not null unique,
 proof_mime text not null check(proof_mime in ('application/pdf','image/jpeg','image/png','image/webp')),
 status text not null default 'draft' check(status in ('draft','submitted','screening','needs_information','staff_review','approved','declined','revoked')),
 consent_at timestamptz not null default clock_timestamp(),
 submitted_at timestamptz,
 review_started_at timestamptz,
 decided_at timestamptz,
 decision_method text check(decision_method in ('ai','staff')),
 decision_reason text,
 reviewer_id uuid references auth.users(id),
 unique(user_id,scope_id)
);
create table private.buklod_mentoring_exemption_audit_v1(
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references private.buklod_mentoring_exemptions_v1(id),
 revision uuid not null,
 action text not null,
 actor_id uuid references auth.users(id),
 occurred_at timestamptz not null default clock_timestamp(),
 reason text not null
);
create table private.buklod_mentoring_exemption_reviewers_v1(
 user_id uuid primary key references auth.users(id),
 granted_by uuid not null references auth.users(id),
 granted_at timestamptz not null default clock_timestamp(),
 revoked_at timestamptz
);
alter table private.buklod_mentoring_exemptions_v1 enable row level security;
alter table private.buklod_mentoring_exemption_audit_v1 enable row level security;
alter table private.buklod_mentoring_exemption_reviewers_v1 enable row level security;
revoke all on private.buklod_mentoring_exemptions_v1,private.buklod_mentoring_exemption_audit_v1,private.buklod_mentoring_exemption_reviewers_v1 from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('buklod-mentoring-exemption-proof','buklod-mentoring-exemption-proof',false,5242880,array['application/pdf','image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
-- Fail closed if a preexisting bucket is public or has different limits.
do $bucket$ begin
 if not exists(select 1 from storage.buckets b where b.id='buklod-mentoring-exemption-proof' and not b.public and b.file_size_limit=5242880 and b.allowed_mime_types @> array['application/pdf','image/jpeg','image/png','image/webp']::text[] and b.allowed_mime_types <@ array['application/pdf','image/jpeg','image/png','image/webp']::text[]) then raise exception 'Exemption bucket configuration mismatch'; end if;
end; $bucket$;
create function private.buklod_exemption_member_v1(p_user uuid,p_scope uuid)
returns boolean language sql stable set search_path='' as $member$
 select p_user is not null and exists(select 1 from public.profiles p where p.id=p_user and p.is_active=true and p.user_deactivated_at is null)
 and exists(select 1 from public.buklod_scopes s where s.id=p_scope and s.scope_type='CLUSTER' and s.status='ACTIVE')
 and public.buklod_user_is_active_scope_member(p_scope,p_user)
 and exists(select 1 from private.buklod_mentoring_commitment_v1 c where c.user_id=p_user and c.scope_id=p_scope and c.agreement_version='20261202.v1');
$member$;
revoke all on function private.buklod_exemption_member_v1(uuid,uuid) from public,anon,authenticated;
create function public.buklod_exemption_proof_upload_v1(p_path text)
returns boolean language sql stable security definer set search_path='' as $upload$
 select auth.uid() is not null and exists(select 1 from private.buklod_mentoring_exemptions_v1 a
 where a.user_id=auth.uid() and a.status='draft' and a.proof_path=p_path and private.buklod_exemption_member_v1(a.user_id,a.scope_id));
$upload$;
revoke all on function public.buklod_exemption_proof_upload_v1(text) from public,anon,authenticated;
grant execute on function public.buklod_exemption_proof_upload_v1(text) to authenticated;
create policy "Exemption proof exact draft upload v1" on storage.objects for insert to authenticated
with check(bucket_id='buklod-mentoring-exemption-proof' and public.buklod_exemption_proof_upload_v1(name));
-- No authenticated SELECT or UPDATE policy. Private proof is never a BSOC attachment.
create function public.buklod_prepare_mentoring_exemption_v1(p_scope_id uuid,p_role text,p_ministry text,p_location text,p_years integer,p_purpose text,p_mime text,p_consent boolean)
returns jsonb language plpgsql security definer set search_path='' as $prepare$
declare actor uuid:=auth.uid(); a private.buklod_mentoring_exemptions_v1; rev uuid:=gen_random_uuid(); ext text; fullname text;
begin
 if not exists(select 1 from private.buklod_mentoring_entry_cutover_v1 where singleton and enabled) then
  raise exception 'Mentoring exemption intake is not yet enabled' using errcode='55000';
 end if;
 if not coalesce(private.buklod_exemption_member_v1(actor,p_scope_id),false) or p_consent is distinct from true then raise exception 'Active Cluster membership, commitment and proof processing consent required' using errcode='42501'; end if;
 if length(trim(coalesce(p_role,''))) not between 2 and 120 or length(trim(coalesce(p_ministry,''))) not between 2 and 200 or length(trim(coalesce(p_location,''))) not between 2 and 200 or p_years is null or p_years not between 0 and 100 or length(trim(coalesce(p_purpose,''))) not between 15 and 1500 then raise exception 'Complete the required ministry information'; end if;
 ext:=case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' else null end;
 if ext is null then raise exception 'Only PDF or image proof is allowed'; end if;
 select trim(p.full_name) into fullname from public.profiles p where p.id=actor;
 if length(coalesce(fullname,''))<2 then raise exception 'Complete your registered name first'; end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:exemption:'||actor::text||':'||p_scope_id::text,0));
 select * into a from private.buklod_mentoring_exemptions_v1 where user_id=actor and scope_id=p_scope_id for update;
 if found and a.status not in ('draft','needs_information','declined','revoked') then raise exception 'Existing application is under review or approved'; end if;
 if a.id is null then
  insert into private.buklod_mentoring_exemptions_v1(user_id,scope_id,revision,applicant_name,ministry_role,ministry_name,ministry_location,years,purpose,proof_path,proof_mime)
  values(actor,p_scope_id,rev,fullname,trim(p_role),trim(p_ministry),trim(p_location),p_years,trim(p_purpose),actor::text||'/'||rev::text||'.'||ext,p_mime) returning * into a;
 else
  update private.buklod_mentoring_exemptions_v1 set revision=rev,applicant_name=fullname,ministry_role=trim(p_role),ministry_name=trim(p_ministry),ministry_location=trim(p_location),years=p_years,purpose=trim(p_purpose),proof_path=actor::text||'/'||rev::text||'.'||ext,proof_mime=p_mime,status='draft',consent_at=clock_timestamp(),submitted_at=null,review_started_at=null,decided_at=null,decision_method=null,decision_reason=null,reviewer_id=null where id=a.id returning * into a;
 end if;
 insert into private.buklod_mentoring_exemption_audit_v1(application_id,revision,action,actor_id,reason) values(a.id,a.revision,'draft',actor,'Applicant prepared private proof');
 return jsonb_build_object('id',a.id,'revision',a.revision,'proof_path',a.proof_path);
end; $prepare$;
revoke all on function public.buklod_prepare_mentoring_exemption_v1(uuid,text,text,text,integer,text,text,boolean) from public,anon,authenticated;
grant execute on function public.buklod_prepare_mentoring_exemption_v1(uuid,text,text,text,integer,text,text,boolean) to authenticated;
create function public.buklod_submit_mentoring_exemption_v1(p_id uuid,p_revision uuid)
returns jsonb language plpgsql security definer set search_path='' as $submit$
declare actor uuid:=auth.uid(); a private.buklod_mentoring_exemptions_v1; c uuid;
begin
 select * into a from private.buklod_mentoring_exemptions_v1 where id=p_id and user_id=actor for update;
 if actor is null or not found or a.revision is distinct from p_revision or not coalesce(private.buklod_exemption_member_v1(actor,a.scope_id),false) then raise exception 'Application unavailable' using errcode='42501'; end if;
 if a.status<>'draft' then return jsonb_build_object('id',a.id,'revision',a.revision,'status',a.status); end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='buklod-mentoring-exemption-proof' and o.name=a.proof_path and o.metadata->>'mimetype'=a.proof_mime) then raise exception 'Upload the required private proof first'; end if;
 c:=a.case_id;
 if c is null then
  insert into public.user_feedback(user_id,category,title,message,diagnostics) values(actor,'other','Mentoring exemption request','Ministry qualification exemption submitted. Private proof is accessible only through authorized review.',jsonb_build_object('type','mentoring_exemption','application_id',a.id)) returning id into c;
 else
  update public.user_feedback set status='new',resolution=null,resolved_at=null,updated_at=clock_timestamp() where id=c and user_id=actor;
 end if;
 update private.buklod_mentoring_exemptions_v1 set status='submitted',case_id=c,submitted_at=clock_timestamp() where id=a.id;
 insert into private.buklod_mentoring_exemption_audit_v1(application_id,revision,action,actor_id,reason) values(a.id,a.revision,'submitted',actor,'Submitted one private ministry proof');
 return jsonb_build_object('id',a.id,'revision',a.revision,'status','submitted');
end; $submit$;
revoke all on function public.buklod_submit_mentoring_exemption_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_submit_mentoring_exemption_v1(uuid,uuid) to authenticated;
create function public.buklod_my_mentoring_exemption_v1(p_scope_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $status$
declare actor uuid:=auth.uid(); a private.buklod_mentoring_exemptions_v1;
begin
 if actor is null or not public.buklod_user_is_active_scope_member(p_scope_id,actor) then raise exception 'Active membership required' using errcode='42501'; end if;
 select * into a from private.buklod_mentoring_exemptions_v1 where user_id=actor and scope_id=p_scope_id;
 return jsonb_build_object('id',a.id,'revision',a.revision,'status',coalesce(a.status,'none'),'reason',a.decision_reason,'case_id',a.case_id,'approved_at',a.decided_at,
 'name',(select full_name from public.profiles where id=actor),'commitment_ok',private.buklod_exemption_member_v1(actor,p_scope_id));
end; $status$;
revoke all on function public.buklod_my_mentoring_exemption_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_mentoring_exemption_v1(uuid) to authenticated;
-- Authenticated caller is checked by Edge worker; only service role can lease exact application.
create function public.buklod_claim_mentoring_exemption_review_v1(p_id uuid,p_user_id uuid,p_revision uuid)
returns jsonb language plpgsql security definer set search_path='' as $claim$
declare a private.buklod_mentoring_exemptions_v1;
begin
 select * into a from private.buklod_mentoring_exemptions_v1 where id=p_id and user_id=p_user_id and revision=p_revision for update;
 if not found or not coalesce(private.buklod_exemption_member_v1(a.user_id,a.scope_id),false) then return null; end if;
 if a.status='screening' and a.review_started_at<clock_timestamp()-interval '2 minutes' then
  update private.buklod_mentoring_exemptions_v1 set status='staff_review',decision_reason='Automated review interrupted; support will review' where id=a.id; return null;
 end if;
 if a.status<>'submitted' then return null; end if;
 update private.buklod_mentoring_exemptions_v1 set status='screening',review_started_at=clock_timestamp() where id=a.id;
 return jsonb_build_object('id',a.id,'revision',a.revision,'name',a.applicant_name,'role',a.ministry_role,'proof_path',a.proof_path,'mime',a.proof_mime);
end; $claim$;
revoke all on function public.buklod_claim_mentoring_exemption_review_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_claim_mentoring_exemption_review_v1(uuid,uuid,uuid) to service_role;
create function public.buklod_finish_mentoring_exemption_ai_v1(p_id uuid,p_revision uuid,p_decision text,p_model text)
returns boolean language plpgsql security definer set search_path='' as $finish$
declare a private.buklod_mentoring_exemptions_v1; outcome text; reason text;
begin
 select * into a from private.buklod_mentoring_exemptions_v1 where id=p_id and revision=p_revision for update;
 if not found or a.status<>'screening' or a.review_started_at<clock_timestamp()-interval '2 minutes' then return false; end if;
 outcome:=case when p_decision='approved' and coalesce(private.buklod_exemption_member_v1(a.user_id,a.scope_id),false) and p_model like 'gemini-%' then 'approved' when p_decision='needs_information' then 'needs_information' else 'staff_review' end;
 reason:=case outcome when 'approved' then 'AI found sufficient readable ministry qualification proof; signature authenticity not certified.' when 'needs_information' then 'Provide a clearer document showing your name and ministry qualification.' else 'Support review required; no automatic rejection.' end;
 update private.buklod_mentoring_exemptions_v1 set status=outcome,decided_at=clock_timestamp(),decision_method='ai',decision_reason=reason where id=a.id;
 insert into private.buklod_mentoring_exemption_audit_v1(application_id,revision,action,reason) values(a.id,a.revision,outcome,reason);
 if outcome='approved' then update public.user_feedback set status='resolved',resolution='Mentoring exemption approved',resolved_at=clock_timestamp(),updated_at=clock_timestamp() where id=a.case_id; end if;
 return true;
end; $finish$;
revoke all on function public.buklod_finish_mentoring_exemption_ai_v1(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.buklod_finish_mentoring_exemption_ai_v1(uuid,uuid,text,text) to service_role;
-- Grant is only exemption from mentoring prerequisite; never a stage entitlement.
create function private.buklod_has_mentoring_exemption_v1(p_user uuid,p_scope uuid)
returns boolean language sql stable set search_path='' as $grant$
 select coalesce(private.buklod_exemption_member_v1(p_user,p_scope),false)
 and exists(select 1 from private.buklod_mentoring_exemptions_v1 a where a.user_id=p_user and a.scope_id=p_scope and a.status='approved');
$grant$;
revoke all on function private.buklod_has_mentoring_exemption_v1(uuid,uuid) from public,anon,authenticated;
-- Delegated reviewer must also hold existing BSOC manage authority and be assigned the case.
create function private.buklod_exemption_can_review_v1(p_id uuid)
returns boolean language sql stable set search_path='' as $canreview$
 select auth.uid() is not null and exists(select 1 from private.buklod_mentoring_exemptions_v1 a
 left join public.user_feedback c on c.id=a.case_id
 where a.id=p_id and a.user_id<>auth.uid() and (public.buklod_is_system_admin() or
 (c.assigned_to=auth.uid() and public.buklod_bsoc_can('bsoc.support.manage') and exists(select 1 from private.buklod_mentoring_exemption_reviewers_v1 r where r.user_id=auth.uid() and r.revoked_at is null))));
$canreview$;
revoke all on function private.buklod_exemption_can_review_v1(uuid) from public,anon,authenticated;
create function public.buklod_admin_set_exemption_reviewer_v1(p_user_id uuid,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $delegate$
begin
 if auth.uid() is null or not coalesce(public.buklod_is_system_admin(),false) or p_user_id is null or p_user_id=auth.uid() or p_enabled is null then raise exception 'System Admin delegation required' using errcode='42501'; end if;
 if p_enabled then
  if not exists(select 1 from public.profiles p where p.id=p_user_id and p.is_active=true and p.user_deactivated_at is null) then raise exception 'Active reviewer required'; end if;
  insert into private.buklod_mentoring_exemption_reviewers_v1(user_id,granted_by) values(p_user_id,auth.uid())
  on conflict(user_id) do update set revoked_at=null,granted_by=excluded.granted_by,granted_at=clock_timestamp();
 else
  update private.buklod_mentoring_exemption_reviewers_v1 set revoked_at=clock_timestamp() where user_id=p_user_id and revoked_at is null;
 end if;
end; $delegate$;
revoke all on function public.buklod_admin_set_exemption_reviewer_v1(uuid,boolean) from public,anon,authenticated;
grant execute on function public.buklod_admin_set_exemption_reviewer_v1(uuid,boolean) to authenticated;
create function public.buklod_list_mentoring_exemption_reviews_v1(p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $list$
begin
 if auth.uid() is null or not (coalesce(public.buklod_is_system_admin(),false) or (coalesce(public.buklod_bsoc_can('bsoc.support.manage'),false) and exists(select 1 from private.buklod_mentoring_exemption_reviewers_v1 r where r.user_id=auth.uid() and r.revoked_at is null))) then raise exception 'Authorized exemption reviewer required' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(q) order by q.submitted_at desc),'[]'::jsonb) from
 (select a.id,a.revision,a.case_id,a.applicant_name,a.ministry_role,a.ministry_name,a.ministry_location,a.years,a.purpose,a.status,a.submitted_at,a.decision_reason
 from private.buklod_mentoring_exemptions_v1 a where a.status<>'draft' and private.buklod_exemption_can_review_v1(a.id)
 order by a.submitted_at desc nulls last limit greatest(1,least(coalesce(p_limit,30),100))) q);
end; $list$;
revoke all on function public.buklod_list_mentoring_exemption_reviews_v1(integer) from public,anon,authenticated;
grant execute on function public.buklod_list_mentoring_exemption_reviews_v1(integer) to authenticated;
create function public.buklod_open_mentoring_exemption_proof_v1(p_id uuid,p_revision uuid)
returns text language plpgsql security definer set search_path='' as $open$
declare a private.buklod_mentoring_exemptions_v1;
begin
 if not coalesce(private.buklod_exemption_can_review_v1(p_id),false) then raise exception 'Proof review not authorized' using errcode='42501'; end if;
 select * into a from private.buklod_mentoring_exemptions_v1 where id=p_id and revision=p_revision and status<>'draft';
 if not found then raise exception 'Application revision unavailable'; end if;
 insert into private.buklod_mentoring_exemption_audit_v1(application_id,revision,action,actor_id,reason) values(a.id,a.revision,'proof_access',auth.uid(),'Authorized private document review');
 return a.proof_path;
end; $open$;
revoke all on function public.buklod_open_mentoring_exemption_proof_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_open_mentoring_exemption_proof_v1(uuid,uuid) to authenticated;
create function public.buklod_review_mentoring_exemption_v1(p_id uuid,p_revision uuid,p_decision text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $staff$
declare a private.buklod_mentoring_exemptions_v1;
begin
 if not coalesce(private.buklod_exemption_can_review_v1(p_id),false) then raise exception 'Review not authorized' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('approved','needs_information','declined','revoked') or length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Decision and reason required'; end if;
 select * into a from private.buklod_mentoring_exemptions_v1 where id=p_id and revision=p_revision for update;
 if not found or a.status not in ('submitted','screening','staff_review','needs_information','approved') then raise exception 'Application revision unavailable'; end if;
 if a.status='approved' and (p_decision<>'revoked' or not public.buklod_is_system_admin()) then raise exception 'Only System Admin can revoke an approved exemption'; end if;
 if p_decision='revoked' and a.status<>'approved' then raise exception 'Only an approved exemption can be revoked'; end if;
 if p_decision='approved' and (not coalesce(private.buklod_exemption_member_v1(a.user_id,a.scope_id),false)
 or not exists(select 1 from storage.objects o where o.bucket_id='buklod-mentoring-exemption-proof' and o.name=a.proof_path)
 or not exists(select 1 from private.buklod_mentoring_exemption_audit_v1 v where v.application_id=a.id and v.revision=a.revision and v.actor_id=auth.uid() and v.action='proof_access'))
 then raise exception 'Review the current private proof and membership first'; end if;
 update private.buklod_mentoring_exemptions_v1 set status=p_decision,decided_at=clock_timestamp(),decision_method='staff',decision_reason=trim(p_reason),reviewer_id=auth.uid() where id=a.id;
 insert into private.buklod_mentoring_exemption_audit_v1(application_id,revision,action,actor_id,reason) values(a.id,a.revision,p_decision,auth.uid(),trim(p_reason));
 if p_decision in ('approved','declined','revoked') then update public.user_feedback set status='resolved',resolution='Mentoring exemption review: '||p_decision,resolved_at=clock_timestamp(),updated_at=clock_timestamp() where id=a.case_id; end if;
 return jsonb_build_object('id',a.id,'status',p_decision);
end; $staff$;
revoke all on function public.buklod_review_mentoring_exemption_v1(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.buklod_review_mentoring_exemption_v1(uuid,uuid,text,text) to authenticated;

commit;

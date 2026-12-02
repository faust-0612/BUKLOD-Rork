\set ON_ERROR_STOP on
-- Isolated fictional fixture; do not execute against production.
create schema private;
create schema auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.community_posts(id uuid primary key,user_id uuid not null);
create table public.comments(id uuid primary key,user_id uuid not null,post_id uuid not null,parent_id uuid,body text,is_hidden boolean default false,deleted_at timestamptz,created_at timestamptz default now());
create table private.buklod_r36_social_impact_events(id uuid primary key,actor_user_id uuid,creator_user_id uuid,engagement_kind text,qualification_state text,source_entity_id uuid,content_id uuid);
create table public.buklod_points_ledger(user_id uuid,direction text,points integer,activity_type text,source_key text,source_id uuid,created_at timestamptz default now(),claim_state text default 'pending',unique(user_id,source_key));
create function private.buklod_r36_meaningful_text_signal_v1(text) returns jsonb language sql immutable as $$select jsonb_build_object('economic_meaningful_candidate',length(btrim($1))>=4)$$;
-- Fixture settlement contains the exact reviewed production patch anchors.
create function private.buklod_r36_settle_engager_event_v1(p_event_id uuid,p_policy_version text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_event private.buklod_r36_social_impact_events%rowtype;v_cp integer:=2;v_cp_key text;
begin
  select * into v_event from private.buklod_r36_social_impact_events where id=p_event_id;
  if v_event.engagement_kind='comment' then
    v_cp_key:='r36:engager:comment:event:'||v_event.id::text||':cp';
  elsif v_event.engagement_kind='reply' then
    v_cp_key:='r36:engager:reply:event:'||v_event.id::text||':cp';
  else return '{}'::jsonb; end if;
  if v_cp>0 then
    insert into public.buklod_points_ledger(user_id,direction,points,activity_type,source_key,source_id) values(v_event.actor_user_id,'credit',v_cp,'r36_engager_'||v_event.engagement_kind,v_cp_key,v_event.id) on conflict(user_id,source_key) do nothing;
  end if;
  return jsonb_build_object('cp_delta',v_cp);
end $$;
create function public.credit_community_social_points_v2(p_user_id uuid,p_activity_type text,p_source_key text,p_source_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare pts integer:=2;
begin
  insert into public.buklod_points_ledger (user_id,direction,points,activity_type,source_key,source_id) values(p_user_id,'credit',pts,p_activity_type,p_source_key,p_source_id) on conflict(user_id,source_key) do nothing;
end $$;
create function public.reconcile_ministry_service_points_v2(p_assignment_id uuid) returns void language plpgsql security definer as $$
declare rec record;
begin
  select *
  into rec from (select 1 as val) q;
end $$;
create function public.reconcile_weekly_consistency_v2(p_user_id uuid,p_week_start date) returns void language plpgsql security definer as $$
declare cfg record;
begin
  SELECT *
  INTO cfg from (select 1 as val) q;
end $$;
create function public.reconcile_stage_completion_points(uuid) returns void language plpgsql security definer as $$begin return;end$$;
\ir ../supabase/drafts/buklod_wall_comment_reply_shared_budget_release_candidate_20261202.sql

create function private.fixture_issue(a uuid,b uuid,k text,body_text text default 'An original meaningful fictional comment',hidden boolean default false) returns uuid language plpgsql as $$
declare p uuid:=gen_random_uuid();c uuid:=gen_random_uuid();e uuid:=gen_random_uuid();
begin
 insert into public.community_posts values(p,b);
 insert into public.comments(id,user_id,post_id,parent_id,body,is_hidden) values(c,a,p,case when k='reply' then gen_random_uuid() else null end,body_text,hidden);
 if k='legacy' then
  perform public.credit_community_social_points_v2(a,'community_comment','community_comment:'||c::text,c);
  return c;
 end if;
 insert into private.buklod_r36_social_impact_events values(e,a,b,k,'qualified',c,p);
 perform private.buklod_r36_settle_engager_event_v1(e,'r37_standard_social_points_v1');
 return e;
end $$;
do $test$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();d uuid:=gen_random_uuid();e uuid; i integer;
begin
 e:=private.fixture_issue(a,b,'comment');
 perform private.fixture_issue(a,b,'reply');
 perform private.fixture_issue(a,b,'reply');
 perform private.fixture_issue(a,b,'comment');
 perform private.buklod_r36_settle_engager_event_v1(e,'r37_standard_social_points_v1');
 if (select sum(points) from public.buklod_points_ledger where user_id=a)<>6 then raise exception 'Mixed creator cap or retry failed';end if;
 update public.buklod_points_ledger set claim_state='claimed' where user_id=a;
 for i in 1..8 loop
  perform private.fixture_issue(a,gen_random_uuid(),case when i%2=0 then 'reply' else 'comment' end);
 end loop;
 if (select sum(points) from public.buklod_points_ledger where user_id=a)<>20 then raise exception 'Shared global cap failed';end if;
 perform private.fixture_issue(d,d,'reply');
 perform private.fixture_issue(d,b,'reply','too short');
 perform private.fixture_issue(d,b,'comment','This fictional comment has enough characters',true);
 if exists(select 1 from public.buklod_points_ledger where user_id=d) then raise exception 'Self/short/hidden gate failed';end if;
 perform private.fixture_issue(d,b,'legacy');
 perform private.fixture_issue(d,b,'reply');
 perform private.fixture_issue(d,b,'legacy');
 perform private.fixture_issue(d,b,'reply');
 if (select sum(points) from public.buklod_points_ledger where user_id=d)<>6 then raise exception 'Legacy and R37 shared cap failed';end if;
 update public.buklod_points_ledger set created_at=now()-interval '2 days' where user_id=d;
 perform private.fixture_issue(d,b,'reply');
 if (select sum(points) from public.buklod_points_ledger where user_id=d and created_at>=now()-interval '1 minute')<>2 then raise exception 'Day reset failed';end if;
 if has_function_privilege('authenticated','private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer)','execute') then raise exception 'Budget leaked to client';end if;
end $test$;
-- Ensure a second migration execution is safe and does not duplicate patches.
\ir ../supabase/drafts/buklod_wall_comment_reply_shared_budget_release_candidate_20261202.sql
select 'WALL_SHARED_COMMENT_REPLY_FIXTURE_PASS' as result;

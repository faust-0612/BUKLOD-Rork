-- Disposable local PostgreSQL only: synthetic users and minimal dependency contracts.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema private;
create schema cron;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role',current_setting('request.jwt.claim.role',true))$$;
grant usage on schema auth to anon,authenticated,service_role;
create table public.profiles(id uuid primary key,is_active boolean,is_verified boolean,user_deactivated_at timestamptz);
create table public.buklod_rank_history(user_id uuid,rank_order integer,trigger_ledger_id uuid,achievement_source text);
create function private.buklod_is_platform_official_v1(uuid) returns boolean language sql stable as $$select $1='00000000-0000-0000-0000-000000000003'::uuid$$;
create table private.fixture_notifications(recipient uuid,title text,body text,kind text,payload jsonb);
create function public.queue_notification(uuid,text,text,text,jsonb) returns uuid language plpgsql as $$begin insert into private.fixture_notifications values($1,$2,$3,$4,$5);return gen_random_uuid();end$$;
revoke all on function public.queue_notification(uuid,text,text,text,jsonb) from public,anon,authenticated;
create table cron.job(jobname text primary key,schedule text,command text);
create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job values($1,$2,$3) returning 1::bigint$$;
insert into auth.users select ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,4)i;
insert into public.profiles select id,true,id<>'00000000-0000-0000-0000-000000000004'::uuid,null from auth.users;
insert into public.buklod_rank_history select id,2,gen_random_uuid(),'verified' from auth.users where id<>'00000000-0000-0000-0000-000000000002';
insert into public.buklod_rank_history values('00000000-0000-0000-0000-000000000002',40,null,'baseline');

create table private.buklod_pf_cash_ledger(id bigint generated always as identity,person_id uuid,bucket text,entry_type text,direction text,amount_centavos bigint,withdrawal_id uuid,metadata jsonb default '{}',created_at timestamptz);
create function private.buklod_pf_person_for_user_v2(uuid) returns uuid language sql stable as $$select id from public.profiles where id=$1$$;
create function private.buklod_pf_cash_balance_centavos_v3(uuid,text) returns bigint language sql stable as $$select coalesce(sum(case direction when 'CREDIT' then amount_centavos else -amount_centavos end),0)::bigint from private.buklod_pf_cash_ledger where person_id=$1 and bucket=$2$$;
create table public.buklod_scopes(id uuid primary key,scope_type text,status text);
create function public.buklod_scope_can_access_v1(uuid,uuid) returns boolean language sql stable as $$select $1='00000000-0000-0000-0000-000000000010'::uuid and $2='00000000-0000-0000-0000-000000000001'::uuid$$;
create table private.buklod_community_admob_estimate_snapshots(period_key text primary key,source_mode text,observed_at timestamptz,amount_minor bigint);
create table private.buklod_community_settlement_periods(id uuid primary key,period_key text,status text,starts_at timestamptz,ends_at timestamptz);
create table private.buklod_community_qmp_accounts(user_id uuid,settlement_period_id uuid,qualified_qmp bigint);
create table private.buklod_pf_user_links(user_id uuid,person_id uuid);
create table private.buklod_pf_persons(person_id uuid,current_user_id uuid,risk_status text);
create table private.buklod_community_qmp_events(user_id uuid,settlement_period_id uuid,state text,total_qmp bigint,created_at timestamptz);
create table private.buklod_pf_community_designations(person_id uuid,scope_id uuid,effective_from timestamptz,effective_to timestamptz);
-- Fixed canonical denominator in this synthetic fixture, not a replacement for production settlement.
create function private.buklod_pf_total_monthly_qmp_v1(timestamptz,timestamptz) returns bigint language sql stable as $$select 100::bigint$$;
insert into public.buklod_scopes values('00000000-0000-0000-0000-000000000010','CLUSTER','ACTIVE'),('00000000-0000-0000-0000-000000000011','CLUSTER','ACTIVE');
insert into private.buklod_community_admob_estimate_snapshots values(to_char(now() at time zone 'Asia/Manila','YYYY-MM'),'OFFICIAL_ADMOB_API',now(),100000);
insert into private.buklod_community_settlement_periods values('00000000-0000-0000-0000-000000000020',to_char(now() at time zone 'Asia/Manila','YYYY-MM'),'OPEN',now()-interval '1 day',now()+interval '1 day');
insert into private.buklod_pf_user_links select id,id from auth.users;
insert into private.buklod_pf_persons select id,id,'CLEAR' from auth.users;
insert into private.buklod_community_qmp_accounts values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000020',50);
insert into private.buklod_community_qmp_events values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000020','QUALIFIED',50,now());
insert into private.buklod_pf_community_designations values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010',now()-interval '1 day',null);
insert into private.buklod_pf_cash_ledger(person_id,bucket,entry_type,direction,amount_centavos,created_at) values
('00000000-0000-0000-0000-000000000001','AVAILABLE','USER_POOL_SETTLEMENT','CREDIT',400,now()-interval '3 minutes'),
('00000000-0000-0000-0000-000000000001','AVAILABLE','REFERRAL_ONE_TIME_REWARD','CREDIT',2000,now()-interval '2 minutes'),
('00000000-0000-0000-0000-000000000002','AVAILABLE','USER_POOL_SETTLEMENT','CREDIT',999,now()-interval '1 minute');

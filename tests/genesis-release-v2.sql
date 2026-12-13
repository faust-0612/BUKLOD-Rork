-- Temporary database only. No live users or balances.
create schema private;
create schema cron;
create schema storage;
create role authenticated;
create role service_role;
create role anon;
create table cron.job(jobid bigserial,jobname text unique,schedule text,command text,active boolean);
create function cron.alter_job(bigint,active boolean) returns void language sql as $$update cron.job set active=$2 where jobid=$1$$;
create table public.saliksik_rollout(id boolean primary key,member_enabled boolean,updated_at timestamptz);
insert into public.saliksik_rollout values(true,false,null);
create table public.buklod_point_rules(activity_type text primary key,base_points int,is_active boolean,max_points_per_event int);
insert into public.buklod_point_rules values ('saliksik_discover',10,false,10),('saliksik_investigate',20,false,20),('saliksik_master',35,false,35),('saliksik_series',50,false,50);
create table storage.buckets(id text,public boolean);
insert into storage.buckets values('saliksik-source-originals',false);
create table public.bible_verses(translation_code text);
insert into public.bible_verses values('KJV');
create function public.submit_formation_mission_journal_v1(jsonb) returns void language plpgsql security definer as $$
 begin if auth.uid() is null then raise exception 'Authentication required';end if;end $$;
create table public.buklod_church_org_identity_verifications(id int);
create table public.buklod_open_discipleship_resources(id int);
alter table public.buklod_church_org_identity_verifications enable row level security;
alter table public.buklod_open_discipleship_resources enable row level security;
create policy church_identity_read on public.buklod_church_org_identity_verifications for select using(false);
create policy open_discipleship_resource_read on public.buklod_open_discipleship_resources for select using(false);
create policy open_discipleship_resource_insert on public.buklod_open_discipleship_resources for insert with check(false);

create table private.buklod_package_runtime_policy_v1(package_name text primary key,enabled boolean,minimum_supported_version text,recommended_version text,updated_at timestamptz);
insert into private.buklod_package_runtime_policy_v1 values ('org.mzbministry.buklod',false,'2.0.6','2.0.6',null),('unrelated',false,'2.0.6','2.0.6',null);

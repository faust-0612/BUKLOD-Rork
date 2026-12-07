-- Disposable database fixture only. Never run on production.
create schema auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon,service_role;
create table public.profiles(id uuid primary key,full_name text,is_active boolean);
create table public.buklod_scopes(id uuid primary key,scope_type text,status text);
create table public.buklod_scope_memberships(scope_id uuid,user_id uuid,membership_status text,primary key(scope_id,user_id));
create table public.buklod_user_follows(follower_id uuid,followed_user_id uuid,primary key(follower_id,followed_user_id));
create table public.community_posts(id uuid primary key,user_id uuid,group_id uuid,church_id uuid,audience text,body text,category text,created_at timestamptz not null,media_path text,media_mime_type text,media_size_bytes bigint,feed_priority numeric,scope_id uuid,is_hidden boolean,author_only boolean,deleted_at timestamptz);
create index fixture_public_chrono on public.community_posts(created_at desc,id desc) where audience='public' and scope_id is null and is_hidden=false and deleted_at is null;
create table public.buklod_community_post_meta(post_id uuid primary key,privacy text,moderation_state text);
create table public.buklod_community_root_owners(post_id uuid primary key,owner_id uuid);
create table public.reactions(post_id uuid,user_id uuid,reaction text);
create table public.comments(post_id uuid,user_id uuid,is_hidden boolean);
create table public.post_mentions(post_id uuid,mentioned_user_id uuid);
create table public.buklod_feed_weights(component text,weight numeric);
create function public.buklod_is_system_admin() returns boolean language sql stable as $$select false$$;
create function public.buklod_scope_user_is_member_v1(s uuid,u uuid) returns boolean language sql stable as $$select exists(select 1 from public.buklod_scope_memberships m where m.scope_id=s and m.user_id=u and m.membership_status='ACTIVE')$$;
insert into public.profiles values ('00000000-0000-0000-0000-000000000001','Viewer A',true),('00000000-0000-0000-0000-000000000002','Author B',true),('00000000-0000-0000-0000-000000000003','Author C',true),('00000000-0000-0000-0000-000000000004','Inactive',false);
insert into public.buklod_scopes values ('10000000-0000-0000-0000-000000000001','LOCAL','ACTIVE'),('10000000-0000-0000-0000-000000000002','LOCAL','ACTIVE');
insert into public.buklod_scope_memberships values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','ACTIVE'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','ACTIVE');
insert into public.buklod_user_follows values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
insert into public.community_posts(id,user_id,audience,body,category,created_at,is_hidden,author_only)
select ('20000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,case when i%2=0 then '00000000-0000-0000-0000-000000000002'::uuid else '00000000-0000-0000-0000-000000000003'::uuid end,
'public','synthetic '||i,'general',timestamptz '2026-12-01 00:00:00+00'+(i/3)*interval '1 second',false,false from generate_series(1,260) i;
insert into public.buklod_community_post_meta values
('20000000-0000-0000-0000-000000000260','anonymous','approved'),
('20000000-0000-0000-0000-000000000259','public','blocked');
insert into public.buklod_community_root_owners values ('20000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000002');
update public.community_posts set is_hidden=true where id='20000000-0000-0000-0000-000000000258';
update public.community_posts set author_only=true where id='20000000-0000-0000-0000-000000000257';
update public.community_posts set deleted_at=now() where id='20000000-0000-0000-0000-000000000256';
update public.community_posts set scope_id='10000000-0000-0000-0000-000000000001' where id='20000000-0000-0000-0000-000000000255';
insert into public.post_mentions values ('20000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000002');
insert into public.reactions values ('20000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000001','like');
insert into public.comments values ('20000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000001',false),('20000000-0000-0000-0000-000000000260','00000000-0000-0000-0000-000000000001',true);

alter table public.community_posts add column is_reel boolean default false;
alter table public.reactions add column created_at timestamptz default now();
alter table public.comments add column body text, add column created_at timestamptz default now(), add column deleted_at timestamptz;
create function public.can_view_community_post_v2(p uuid) returns boolean language sql stable as $$
select exists(select 1 from public.community_posts cp join public.profiles viewer on viewer.id=auth.uid()
where cp.id=p and viewer.is_active and cp.is_hidden=false and cp.deleted_at is null
and (not coalesce(cp.author_only,false) or cp.user_id=auth.uid())
and cp.audience='public')
$$;

-- Wall must not spend its candidate slots on content owned by other surfaces.
update public.community_posts set is_reel=true where id='20000000-0000-0000-0000-000000000254';
update public.community_posts set body=chr(8203)||chr(8204)||chr(8205)||chr(8288)||body where id='20000000-0000-0000-0000-000000000253';
update public.community_posts set media_path='fixture/marites-old.jpg' where id='20000000-0000-0000-0000-000000000252';

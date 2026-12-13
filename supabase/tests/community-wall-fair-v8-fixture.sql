-- Disposable PostgreSQL only; minimal contract fixture, NOT a production migration.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;
create table public.profiles(id uuid primary key,full_name text,is_active boolean not null);
create table public.community_posts(id uuid primary key,user_id uuid not null,group_id uuid,church_id uuid,audience text not null,scope_id uuid,body text,category text,created_at timestamptz not null,media_path text,media_mime_type text,media_size_bytes bigint,is_reel boolean default false,is_hidden boolean default false,author_only boolean default false,deleted_at timestamptz);
create table public.buklod_community_post_meta(post_id uuid primary key,privacy text,moderation_state text);
create table public.buklod_community_root_owners(post_id uuid primary key,owner_id uuid not null);
create table public.buklod_scopes(id uuid primary key,scope_type text,status text);
create table public.fixture_members(scope_id uuid,actor uuid,primary key(scope_id,actor));
create table public.buklod_user_follows(follower_id uuid,followed_user_id uuid,primary key(follower_id,followed_user_id));
create table public.reactions(post_id uuid,user_id uuid,reaction text,created_at timestamptz);
create table public.comments(post_id uuid,user_id uuid,body text,created_at timestamptz,is_hidden boolean default false,deleted_at timestamptz);
create table public.post_mentions(post_id uuid,mentioned_user_id uuid);
create function public.buklod_is_system_admin() returns boolean language sql stable as $$select false$$;
create function public.buklod_scope_user_is_member_v1(p uuid,u uuid) returns boolean language sql stable as $$select exists(select 1 from public.fixture_members where scope_id=p and actor=u)$$;
create function public.can_view_community_post_v2(p uuid) returns boolean language sql stable as $$select exists(select 1 from public.community_posts where id=p and is_hidden=false and deleted_at is null and (audience='public' or user_id=auth.uid()))$$;
insert into public.profiles select md5('user'||i)::uuid,'User '||i,true from generate_series(1,30) i;
insert into public.community_posts(id,user_id,audience,body,category,created_at)
select md5('post'||i)::uuid,md5('user'||(i%30+1))::uuid,'public','Post '||i,'text',now()-((i%100)||' hours')::interval from generate_series(1,240) i;
insert into public.reactions select md5('post'||i)::uuid,md5('user'||j)::uuid,'like',now() from generate_series(10,240,10) i cross join generate_series(1,20) j;
-- Duplicate and self engagement should not multiply the distinct-participant signal.
insert into public.reactions select * from public.reactions;
insert into public.community_posts(id,user_id,audience,body,category,created_at,author_only)
values(md5('private')::uuid,md5('user2')::uuid,'public','private','text',now(),true),
(md5('anon')::uuid,md5('user2')::uuid,'public','anonymous','text',now(),false),
(md5('blocked')::uuid,md5('user2')::uuid,'public','blocked','text',now(),false);
insert into public.buklod_community_post_meta values(md5('anon')::uuid,'anonymous','approved'),(md5('blocked')::uuid,'public','blocked');
insert into public.buklod_community_root_owners values(md5('anon')::uuid,md5('user2')::uuid);

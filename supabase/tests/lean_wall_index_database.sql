-- Disposable PostgreSQL only. No live fixtures.
begin;
create table public.community_posts(group_id int, created_at timestamp);
insert into public.community_posts values (1, now()), (2, now());
create index idx_posts_group_created on public.community_posts(group_id,created_at desc);
create index community_posts_group_created_idx on public.community_posts(group_id,created_at desc);
\ir ../migrations/20261214171000_lean_wall_duplicate_index.sql
\ir ../migrations/20261214171000_lean_wall_duplicate_index.sql
do $$ begin
 if (select count(*) from public.community_posts) <> 2
    or to_regclass('public.idx_posts_group_created') is not null
    or to_regclass('public.community_posts_group_created_idx') is null then
    raise exception 'Duplicate removal or preservation failed';
 end if;
end $$;
rollback;

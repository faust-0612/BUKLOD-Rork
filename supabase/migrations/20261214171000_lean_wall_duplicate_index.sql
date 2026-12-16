-- #1330. Rollback if needed:
-- CREATE INDEX idx_posts_group_created ON public.community_posts USING btree (group_id, created_at DESC);
do $$
declare
  idx record;
begin
  if to_regclass('public.idx_posts_group_created') is null then return; end if;
  perform set_config('lock_timeout','250ms',true);
  lock table public.community_posts in access exclusive mode nowait;
  for idx in select unnest(array['idx_posts_group_created','community_posts_group_created_idx']) as name loop
    if not exists (
      select from pg_index i
      where i.indrelid='public.community_posts'::regclass
        and i.indexrelid=to_regclass('public.' || idx.name)
        and i.indisvalid and i.indisready and i.indislive and not i.indisreplident
        and not i.indisclustered and not i.indisunique
        and pg_get_indexdef(i.indexrelid) = 'CREATE INDEX ' || idx.name ||
          ' ON public.community_posts USING btree (group_id, created_at DESC)'
    ) then raise exception 'Expected both matching group feed indexes'; end if;
  end loop;
  drop index public.idx_posts_group_created restrict;
end $$;

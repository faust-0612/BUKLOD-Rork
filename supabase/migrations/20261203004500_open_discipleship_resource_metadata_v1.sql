-- Additive metadata only. Existing scope RLS, file permissions and reward functions remain unchanged.
begin;
alter table public.buklod_cluster_resources
  add column if not exists resource_category text not null default 'GENERAL',
  add column if not exists source_attribution text;
alter table public.buklod_cluster_resources
  add constraint buklod_cluster_resources_category_v1_check
  check (resource_category in ('GENERAL','CHURCH_CURRICULUM','MINISTRY_RESOURCE')
    and (resource_category = 'GENERAL' or
      (source_attribution is not null and char_length(btrim(source_attribution)) between 1 and 200)));
commit;

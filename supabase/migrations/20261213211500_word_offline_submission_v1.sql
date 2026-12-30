-- Narrow offline new-Word endpoint; no client-side credit or status minting.
-- Existing revisions remain on the canonical interactive path.
create or replace function public.complete_my_offline_word_v1(
 p_expected_user uuid,p_devotional_id uuid,p_reflection text,p_application text,p_privacy text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_user uuid := auth.uid();
 v_id uuid;
 v_status text;
begin
 if v_user is null or v_user is distinct from p_expected_user then
   raise exception 'Original account required' using errcode='42501';
 end if;
 if p_devotional_id is null then raise exception 'Word required'; end if;
 perform public.buklod_require_active_cluster_membership(v_user);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text||':'||p_devotional_id::text,0));
 select s.id,s.status into v_id,v_status
 from public.devotional_reward_submissions s
 where s.user_id=v_user and s.devotional_id=p_devotional_id for update;
 if v_id is not null then
   -- An acknowledgement lost after a successful submission must not re-grade,
   -- change completion date or award additional points.
   if exists(select 1 from public.reflections r
      where r.user_id=v_user and r.devotional_id=p_devotional_id
      and r.reflection_text=btrim(p_reflection) and r.application_text=btrim(p_application)
      and r.privacy::text=lower(p_privacy)) then
     return jsonb_build_object('ok',true,'submission_id',v_id,'status',v_status,'already_completed',true);
   end if;
   return jsonb_build_object('ok',false,'conflict',true);
 end if;
 return public.complete_my_devotional_v2(p_devotional_id,p_reflection,p_application,p_privacy);
end;
$$;
revoke all on function public.complete_my_offline_word_v1(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.complete_my_offline_word_v1(uuid,uuid,text,text,text) to authenticated;

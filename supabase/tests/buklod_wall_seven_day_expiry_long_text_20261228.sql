-- Run against a migrated schema. No persistent rows or side effects: always roll back.
begin;
do $qa$
declare before_count integer; after_count integer; retired integer; expected integer; rejected boolean := false;
        expire_def text; edit_def text; create_def text;
begin
  select pg_get_functiondef('private.buklod_wall_expire_visible_v1(integer)'::regprocedure) into expire_def;
  if has_function_privilege('anon','private.buklod_wall_expire_visible_v1(integer)','EXECUTE')
     or has_function_privilege('authenticated','private.buklod_wall_expire_visible_v1(integer)','EXECUTE') then
    raise exception 'Expiry operation must not be client callable';
  end if;
  if position('p.created_at<now()-interval ''7 days''' in expire_def)=0
     or position('p.updated_at<now()' in expire_def)>0
     or position('p.body = ''''' in expire_def)>0
     or position('not exists(select 1 from public.community_post_internal_shares' in expire_def)>0 then
    raise exception 'Wrong expiry condition: original creation date applies to all ordinary posts including shared ones';
  end if;
  select pg_get_functiondef('public.update_buklod_community_post_v1(uuid,text)'::regprocedure) into edit_def;
  select pg_get_functiondef(p.oid) into strict create_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_buklod_community_living_post_v2';
  if position('char_length(v_body)>24000' in edit_def)=0 or position('char_length(v_body)>24000' in create_def)=0
    or position('buklod_community_hard_block_v1' in edit_def)=0 or position('buklod_community_hard_block_v1' in create_def)=0 then
    raise exception 'Long text limit or moderation regression';
  end if;
  begin
    perform private.buklod_wall_expire_visible_v1(0);
  exception when others then
    if SQLERRM <> 'invalid expiry batch' then raise; end if;
    rejected := true;
  end;
  if not rejected then raise exception 'Invalid batch was accepted'; end if;
  select count(*) into before_count from public.community_posts p where not p.is_hidden and p.deleted_at is null and (p.created_at>=now()-interval '7 days' or p.category='announcement' or p.devotional_id is not null or private.buklod_is_platform_official_v1(p.user_id));
  select count(*) into expected from public.community_posts p where p.created_at<now()-interval '7 days' and not p.is_hidden and p.deleted_at is null and p.category in ('reflection','discussion','encouragement','testimony') and p.devotional_id is null and p.user_id is not null and not private.buklod_is_platform_official_v1(p.user_id)
and not exists(select 1 from private.buklod_official_wall_audit_v1 a where a.post_id=p.id)
and not exists(select 1 from public.buklod_education_classroom_comments c where c.post_id=p.id)
and not exists(select 1 from public.buklod_community_moderation_events m where m.content_id=p.id)
and not exists(select 1 from public.buklod_community_post_meta m where m.post_id=p.id)
and not exists(select 1 from public.buklod_community_reward_pot_awards a where a.post_id=p.id)
and not exists(select 1 from public.weekly_recognition_publications r where r.post_id=p.id)
and not exists(select 1 from public.buklod_community_resources r where r.post_id=p.id)
and not exists(select 1 from public.buklod_community_resource_refs r where r.post_id=p.id)
and not exists(select 1 from public.buklod_community_dugtongs d where d.root_post_id=p.id)
and not exists(select 1 from public.buklod_community_challenge_members c where c.post_id=p.id)
and not exists(select 1 from public.buklod_community_poll_votes c where c.post_id=p.id)
and not exists(select 1 from private.buklod_community_qmp_events e where e.content_id=p.id and e.state not in ('QUALIFIED','DISQUALIFIED','REVERSED'))
and not exists(select 1 from private.buklod_community_qmp_events e join private.buklod_community_qmp_review_requests r on r.event_id=e.id where e.content_id=p.id and r.status in ('REQUESTED','UNDER_REVIEW'))
 and not exists(select 1 from private.buklod_wall_expired_source_v1 e where e.post_id=p.id)
;
  select private.buklod_wall_expire_visible_v1(250) into retired;
  if retired<>least(expected,250) then raise exception 'Expiry eligibility count mismatch'; end if;
  select count(*) into after_count from public.community_posts p where not p.is_hidden and p.deleted_at is null and (p.created_at>=now()-interval '7 days' or p.category='announcement' or p.devotional_id is not null or private.buklod_is_platform_official_v1(p.user_id));
  if before_count<>after_count then raise exception 'Protected or fresh post removed'; end if;
  if exists(select 1 from public.community_posts p join private.buklod_wall_expired_source_v1 x on x.post_id=p.id where x.expired_at>=transaction_timestamp() and not p.is_hidden and p.deleted_at is null) then raise exception 'Expired post still visible'; end if;
end $qa$;
rollback;

-- Execute only against disposable fixture DB.
do $$
begin
 if has_function_privilege('anon','public.get_buklod_public_community_feed_v8_session(uuid,uuid,boolean,integer,integer)','EXECUTE') then raise exception 'anon endpoint access'; end if;
 if has_table_privilege('authenticated','private.buklod_wall_feed_sessions_v8','SELECT') then raise exception 'snapshot leak'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub',md5('user1')::uuid::text,false);
do $$
declare
 a jsonb; b jsonb; page jsonb; session_id uuid; off integer:=0;
 ids uuid[]:='{}'; top_a uuid[]; top_b uuid[]; n integer; seen_anon boolean:=false;
begin
 a:=public.get_buklod_public_community_feed_v8_session(null,null,false,8,0);
 session_id:=(a->>'session_id')::uuid;
 if jsonb_array_length(a->'rows')<>8 then raise exception 'first page size'; end if;
 b:=public.get_buklod_public_community_feed_v8_session(null,session_id,false,8,0);
 if a<>b then raise exception 'background revalidation reshuffled'; end if;
 select array_agg((j->>'id')::uuid) into top_a from jsonb_array_elements(a->'rows') j;
 loop
   page:=public.get_buklod_public_community_feed_v8_session(null,session_id,false,case when off=0 then 8 else 40 end,off);
   if exists(select 1 from jsonb_array_elements(page->'rows') j where (j->>'id')::uuid=any(ids)) then raise exception 'duplicate page'; end if;
   if exists(select 1 from jsonb_array_elements(page->'rows') j where (j->>'id')::uuid in (md5('private')::uuid,md5('blocked')::uuid)) then raise exception 'private or blocked row'; end if;
   if exists(select 1 from jsonb_array_elements(page->'rows') j where (j->>'id')::uuid=md5('anon')::uuid and (j->>'user_id' is not null or j->>'author_name'<>'Anonymous BUKLOD Member')) then raise exception 'anonymous owner leak'; end if;
   if exists(select 1 from jsonb_array_elements(page->'rows') j where (j->>'id')::uuid=md5('anon')::uuid) then seen_anon:=true; end if;
   ids:=ids||coalesce((select array_agg((j->>'id')::uuid) from jsonb_array_elements(page->'rows') j),'{}');
   exit when not (page->>'has_more')::boolean;
   if (page->>'next_offset')::integer<=off then raise exception 'cursor stalled'; end if;
   off:=(page->>'next_offset')::integer;
 end loop;
 if cardinality(ids)<>241 or not seen_anon then raise exception 'candidate exhaustion/anonymous missing: %',cardinality(ids); end if;
 b:=public.get_buklod_public_community_feed_v8_session(null,session_id,true,8,0);
 if b->>'session_id'=a->>'session_id' then raise exception 'refresh did not rotate session'; end if;
 select array_agg((j->>'id')::uuid) into top_b from jsonb_array_elements(b->'rows') j;
 select count(*) into n from unnest(top_b) j where not(j=any(top_a));
 if n<3 then raise exception 'insufficient refresh novelty: %',n; end if;
 perform set_config('request.jwt.claim.sub',md5('user2')::uuid::text,false);
 begin
   perform public.get_buklod_public_community_feed_v8_session(null,session_id,false,8,0);
   raise exception 'cross-account session accepted';
 exception when invalid_parameter_value then null; end;
 begin
   perform public.get_buklod_public_community_feed_v8_session(md5('invalid')::uuid,null,false,8,0);
   raise exception 'invalid location accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;

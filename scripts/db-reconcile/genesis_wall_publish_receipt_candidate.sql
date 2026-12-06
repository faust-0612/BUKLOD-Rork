-- Standby candidate. No client grant or production execution in this file.
-- Keep one receipt per authenticated owner and operation, even after post deletion.
create table if not exists private.buklod_wall_publish_receipt_v1 (
 owner_id uuid not null,
 operation_id uuid not null,
 payload_sha256 bytea not null check (octet_length(payload_sha256)=32),
 post_id uuid not null,
 created_at timestamptz not null default now(),
 primary key(owner_id,operation_id)
);
alter table private.buklod_wall_publish_receipt_v1 enable row level security;
revoke all on private.buklod_wall_publish_receipt_v1 from public, anon, authenticated, service_role;

create or replace function public.buklod_publish_wall_once_v1(
 p_owner_id uuid, p_operation_id uuid, p_audience text, p_group_id uuid,
 p_category text, p_body text, p_mentions uuid[], p_duration numeric, p_media jsonb
) returns uuid language plpgsql security definer set search_path = '' as $fn$
declare
 actor uuid := auth.uid();
 fingerprint bytea;
 existing private.buklod_wall_publish_receipt_v1%rowtype;
 item jsonb;
 first_item jsonb;
 first_photo jsonb;
 item_count integer;
 video_count integer := 0;
 gif_count integer := 0;
 video_present boolean := false;
 media_path text;
 mime text;
 media_size bigint;
 new_id uuid;
 attached integer;
begin
 if actor is null or actor is distinct from p_owner_id or p_operation_id is null then
  raise exception 'Authentication or operation mismatch' using errcode='42501';
 end if;
 if not exists(select 1 from public.profiles p where p.id=actor and p.is_active=true) then
  raise exception 'Active account required' using errcode='42501';
 end if;
 if p_media is null or jsonb_typeof(p_media) is distinct from 'array'
  or octet_length(p_media::text)>65536 or octet_length(coalesce(p_body,''))>65536
  or cardinality(coalesce(p_mentions,'{}'::uuid[]))>100 then
  raise exception 'Invalid publish payload' using errcode='22023';
 end if;
 item_count := jsonb_array_length(p_media);
 if item_count>11 then raise exception 'Too many media items' using errcode='22023'; end if;
 fingerprint := pg_catalog.sha256(pg_catalog.convert_to(
  jsonb_build_array(p_audience,p_group_id,p_category,p_body,coalesce(p_mentions,'{}'::uuid[]),p_duration,p_media)::text,'UTF8'));
 -- Lock serializes concurrent attempts; hash collisions only serialize unrelated operations.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text||':'||p_operation_id::text,0));
 select * into existing from private.buklod_wall_publish_receipt_v1
  where owner_id=actor and operation_id=p_operation_id;
 if found then
  if existing.payload_sha256 is distinct from fingerprint then
   raise exception 'Operation payload conflict' using errcode='22023';
  end if;
  return existing.post_id;
 end if;
 for item in select value from jsonb_array_elements(p_media) loop
  if jsonb_typeof(item) is distinct from 'object' or
   (item - array['media_path','media_mime_type','media_size_bytes','preview_path','preview_bytes']) <> '{}'::jsonb
   or jsonb_typeof(item->'media_path') is distinct from 'string'
   or jsonb_typeof(item->'media_mime_type') is distinct from 'string'
   or jsonb_typeof(item->'media_size_bytes') is distinct from 'number' then
   raise exception 'Invalid media item' using errcode='22023';
  end if;
  media_path := item->>'media_path';
  mime := lower(item->>'media_mime_type');
  media_size := (item->>'media_size_bytes')::bigint;
  if split_part(media_path,'/',1) is distinct from actor::text
    or split_part(media_path,'/',2)='' or media_size<=0
    or not exists(select 1 from storage.objects o where o.bucket_id='community-media' and o.name=media_path) then
   raise exception 'Uploaded media not found for owner' using errcode='42501';
  end if;
  if mime like 'video/%' then video_count:=video_count+1; video_present:=true;
  elsif mime='image/gif' then gif_count:=gif_count+1;
  elsif mime not like 'image/%' then raise exception 'Unsupported media' using errcode='22023';
  end if;
  if first_item is null then first_item:=item; end if;
 end loop;
 if gif_count>0 and item_count<>1 then raise exception 'GIF must be the only media item' using errcode='22023'; end if;
 if video_count>1 or item_count-video_count>10 then raise exception 'Media limit exceeded' using errcode='22023'; end if;
 if (select count(distinct value->>'media_path') from jsonb_array_elements(p_media))<>item_count then
  raise exception 'Duplicate media paths' using errcode='22023';
 end if;
 if not video_present then first_photo:=first_item; end if;
 -- Use the existing canonical write and its existing BP/QMP, membership and mention rules.
 new_id := public.create_buklod_community_post_v3(
  p_audience,p_group_id,p_category,
  case when trim(coalesce(p_body,''))<>'' then p_body
       when video_present then 'Shared a video.'
       when gif_count=1 then 'Shared a GIF.'
       when item_count=0 then 'Shared an update.'
       else coalesce(p_body,'') end,
  first_photo->>'media_path',first_photo->>'media_mime_type',(first_photo->>'media_size_bytes')::bigint,
  coalesce(p_mentions,'{}'::uuid[]),p_duration,false);
 if new_id is null then raise exception 'Missing canonical post id'; end if;
 if item_count>0 then
  attached:=public.set_buklod_post_media_v7(new_id,p_media);
  if attached is distinct from item_count then raise exception 'Canonical media count mismatch'; end if;
 end if;
 insert into private.buklod_wall_publish_receipt_v1(owner_id,operation_id,payload_sha256,post_id)
 values(actor,p_operation_id,fingerprint,new_id);
 return new_id;
end;
$fn$;
revoke all on function public.buklod_publish_wall_once_v1(uuid,uuid,text,uuid,text,text,uuid[],numeric,jsonb) from public, anon, authenticated, service_role;

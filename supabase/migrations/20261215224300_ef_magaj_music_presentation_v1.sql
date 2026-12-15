-- DEV migration source. Apply through the existing migration pipeline only.
-- This is public display metadata, not an audio upload or hosted catalog.
create table public.buklod_ef_magaj_presentation_v1(
 singleton boolean primary key default true check(singleton),
 revision integer not null default 1 check(revision>0),
 presentation jsonb not null check(octet_length(presentation::text)<=262144),
 updated_at timestamptz not null default now()
);
alter table public.buklod_ef_magaj_presentation_v1 enable row level security;
revoke all on public.buklod_ef_magaj_presentation_v1 from public,anon,authenticated;
grant select on public.buklod_ef_magaj_presentation_v1 to anon,authenticated;
create policy ef_magaj_display_read on public.buklod_ef_magaj_presentation_v1 for select to anon,authenticated using (singleton);
insert into public.buklod_ef_magaj_presentation_v1(singleton,presentation)
values(true,'{"title":"Music","album":"EF MAGAJ MUSIC","description":"","cover":"","tracks":{}}');
create function private.buklod_ef_magaj_cover_valid_v1(p_cover text) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare b bytea;
begin
 if p_cover='' then return true; end if;
 if p_cover is null or length(p_cover)>43715 or p_cover !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$' then return false; end if;
 b:=decode(substr(p_cover,24),'base64');
 return octet_length(b) between 4 and 32768 and substring(b from 1 for 3)=decode('ffd8ff','hex') and substring(b from octet_length(b)-1 for 2)=decode('ffd9','hex');
exception when invalid_parameter_value then return false;
end $$;
revoke all on function private.buklod_ef_magaj_cover_valid_v1(text) from public,anon,authenticated,service_role;
create function public.save_buklod_ef_magaj_presentation_v1(p_expected_revision integer,p_presentation jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k text; v jsonb; r public.buklod_ef_magaj_presentation_v1%rowtype;
begin
 if (select auth.uid()) is null or not coalesce(public.is_system_admin(),false) then raise exception 'System Admin authorization required' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<1 or p_presentation is null or jsonb_typeof(p_presentation)<>'object' or octet_length(p_presentation::text)>262144 then raise exception 'Invalid presentation'; end if;
 if not (p_presentation ?& array['title','album','description','cover','tracks']) or exists(select 1 from jsonb_object_keys(p_presentation) x where x not in ('title','album','description','cover','tracks')) then raise exception 'Invalid presentation fields'; end if;
 if jsonb_typeof(p_presentation->'title')<>'string' or char_length(btrim(p_presentation->>'title')) not between 1 and 80 or jsonb_typeof(p_presentation->'album')<>'string' or char_length(btrim(p_presentation->>'album')) not between 1 and 160 or jsonb_typeof(p_presentation->'description')<>'string' or char_length(p_presentation->>'description')>500 or jsonb_typeof(p_presentation->'cover')<>'string' or not private.buklod_ef_magaj_cover_valid_v1(p_presentation->>'cover') then raise exception 'Invalid album details'; end if;
 if jsonb_typeof(p_presentation->'tracks')<>'object' then raise exception 'Invalid tracks'; end if;
 if (select count(*) from jsonb_object_keys(p_presentation->'tracks'))>128 then raise exception 'Too many song overrides'; end if;
 for k,v in select key,value from jsonb_each(p_presentation->'tracks') loop
  if k !~ '^[a-z0-9][a-z0-9-]{0,63}$' or k in ('constructor','prototype','__proto__') or jsonb_typeof(v)<>'object' then raise exception 'Invalid song ID or details'; end if;
  if exists(select 1 from jsonb_object_keys(v) x where x not in ('title','artist','description','cover','hidden','order')) then raise exception 'Invalid song field'; end if;
  if v?'title' and (jsonb_typeof(v->'title')<>'string' or char_length(btrim(v->>'title')) not between 1 and 160) then raise exception 'Invalid song title'; end if;
  if v?'artist' and (jsonb_typeof(v->'artist')<>'string' or char_length(v->>'artist')>160) then raise exception 'Invalid artist'; end if;
  if v?'description' and (jsonb_typeof(v->'description')<>'string' or char_length(v->>'description')>500) then raise exception 'Invalid description'; end if;
  if v?'cover' and (jsonb_typeof(v->'cover')<>'string' or not private.buklod_ef_magaj_cover_valid_v1(v->>'cover')) then raise exception 'Invalid song image'; end if;
  if v?'hidden' and jsonb_typeof(v->'hidden')<>'boolean' then raise exception 'Invalid visibility'; end if;
  if v?'order' and (jsonb_typeof(v->'order')<>'number' or v->>'order' !~ '^[0-9]{1,5}$' or (v->>'order')::integer>10000) then raise exception 'Invalid song order'; end if;
 end loop;
 update public.buklod_ef_magaj_presentation_v1 set presentation=p_presentation,revision=revision+1,updated_at=now() where singleton and revision=p_expected_revision returning * into r;
 if not found then raise exception 'Settings changed. Reload before saving.' using errcode='40001'; end if;
 return jsonb_build_object('revision',r.revision,'presentation',r.presentation);
end $$;
revoke all on function public.save_buklod_ef_magaj_presentation_v1(integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_buklod_ef_magaj_presentation_v1(integer,jsonb) to authenticated;

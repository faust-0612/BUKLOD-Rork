-- No client read or write grants. Receipts are separate from release authorization.
create table private.genesis33_native_events(
 installation text not null check(installation ~ '^[0-9a-f]{64}$'),
 seq bigint not null check(seq>0),
 event jsonb not null check(jsonb_typeof(event)='object' and octet_length(event::text)<1024),
 client_hash text check(client_hash ~ '^[0-9a-f]{64}$'),
 received_at timestamptz not null default statement_timestamp(),
 primary key(installation,seq)
);
alter table private.genesis33_native_events enable row level security;
revoke all on private.genesis33_native_events from public,anon,authenticated,service_role;
create function public.genesis33_receive(installation_hash text, client_digest text, events jsonb)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare item jsonb; n bigint; previous bigint;
begin
 if events is null or jsonb_typeof(events)<>'array' or jsonb_array_length(events) not between 1 and 256 then raise exception 'invalid size';end if;
 perform pg_advisory_xact_lock(hashtextextended(installation_hash,33));
 select coalesce(max(seq),0) into previous from private.genesis33_native_events where installation=installation_hash;
 for item in select value from jsonb_array_elements(events) loop
  n:=(item->>'sequence')::bigint;
  if not(item ?& array['sequence','attempt','kind','value','at']) or
    item - array['sequence','attempt','kind','value','at'] <> '{}'::jsonb or
    coalesce(item->>'attempt','') !~ '^[0-9a-f]{64}$' or
    coalesce(item->>'kind','') not in ('start','offer','selected','embedded','content','exception','previousCrash','previousExit','noManifest','directive','route')
    or n is null or n>previous+1 then raise exception 'invalid event or sequence gap'; end if;
  if n<=previous then
   if not exists(select from private.genesis33_native_events where installation=installation_hash and seq=n and event=item)
     then raise exception 'conflicting event';end if;
  else
   insert into private.genesis33_native_events(installation,seq,event,client_hash) values(installation_hash,n,item,client_digest);
   previous:=n;
  end if;
 end loop;
 return true;
end $$;
revoke all on function public.genesis33_receive(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.genesis33_receive(text,text,jsonb) to service_role;
do $$ begin
 if has_function_privilege('anon','public.genesis33_receive(text,text,jsonb)','execute')
 or has_function_privilege('authenticated','public.genesis33_receive(text,text,jsonb)','execute')
 or has_table_privilege('service_role','private.genesis33_native_events','select')
 then raise exception 'unsafe event access'; end if;
end $$;

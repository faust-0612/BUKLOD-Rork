-- Run only in the fresh local disposable database after the Drawer migration.
begin;
set local role authenticated;
do $test$
declare
 a constant uuid:='00000000-0000-0000-0000-000000000011';
 b constant uuid:='00000000-0000-0000-0000-000000000012';
 item_a jsonb:=jsonb_build_object('id','note-a','userId',a::text,'status','ACTIVE');
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 insert into public.buklod_smart_drawer_items(user_id,id,revision,item) values(a,'note-a',1,item_a);
 insert into storage.objects values('buklod-personal-drawer',a::text||'/note-a/asset-a');
 begin
  insert into storage.objects values('buklod-personal-drawer',a::text||'/unexpected/nested/path');
  raise exception 'Invalid asset path accepted';
 exception when insufficient_privilege then null; end;
 begin
  update public.buklod_smart_drawer_items set revision=3 where user_id=a and id='note-a';
  raise exception 'Skipped revision accepted';
 exception when serialization_failure then null; end;
 begin
  update public.buklod_smart_drawer_items set revision=2,item=null where user_id=a and id='note-a';
  raise exception 'Active note permanently deleted';
 exception when check_violation then null; end;
 update public.buklod_smart_drawer_items set revision=2,item=jsonb_set(item,'{status}','"RECENTLY_REMOVED"') where user_id=a and id='note-a' and revision=1;
 if not found then raise exception 'Owner status update failed'; end if;
 update public.buklod_smart_drawer_items set revision=3,item=null where user_id=a and id='note-a' and revision=2;
 if not found then raise exception 'Owner tombstone creation failed'; end if;
 begin
  update public.buklod_smart_drawer_items set revision=4,item=item_a where user_id=a and id='note-a';
  raise exception 'Tombstone resurrection accepted';
 exception when check_violation then null; end;
 perform set_config('request.jwt.claim.sub',b::text,true);
 if exists(select 1 from public.buklod_smart_drawer_items where user_id=a) then raise exception 'Cross-account metadata read'; end if;
 if exists(select 1 from storage.objects where name=a::text||'/note-a/asset-a') then raise exception 'Cross-account file read'; end if;
 update public.buklod_smart_drawer_items set revision=4 where user_id=a;
 if found then raise exception 'Cross-account metadata update'; end if;
 delete from storage.objects where name=a::text||'/note-a/asset-a';
 if found then raise exception 'Cross-account file deletion'; end if;
 begin
  insert into storage.objects values('buklod-personal-drawer',a::text||'/note-a/asset-b');
  raise exception 'Cross-account asset write';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.buklod_smart_drawer_items(user_id,id,revision,item) values(a,'note-b',1,jsonb_build_object('id','note-b','userId',a::text,'status','ACTIVE'));
  raise exception 'Cross-account note write';
 exception when insufficient_privilege then null; end;
end
$test$;
reset role;
set local role anon;
do $anon$
begin
 perform set_config('request.jwt.claim.sub','',true);
 if exists(select 1 from storage.objects) then raise exception 'Anonymous asset read'; end if;
 begin
  perform 1 from public.buklod_smart_drawer_items;
  raise exception 'Anonymous note read permitted';
 exception when insufficient_privilege then null; end;
end
$anon$;
rollback;

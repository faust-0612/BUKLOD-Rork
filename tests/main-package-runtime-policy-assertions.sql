-- Disposable database only; candidate itself installs disabled.
begin;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $test$ begin
 if public.buklod_get_client_runtime_config_v2('production','1.3.6','org.mzbministry.buklod','android') is distinct from public.get_client_runtime_config('production','1.3.6') then raise exception 'Disabled must preserve base'; end if;
end $test$;
update private.buklod_package_runtime_policy_v1 set enabled=true;
do $test$
declare v jsonb; pkg text;
begin
 v:=public.buklod_get_client_runtime_config_v2('production','1.3.6','org.mzbministry.buklod','android');
 if v->>'update_required' is distinct from 'true' or v->>'minimum_supported_version' is distinct from '2.0.6' or v#>>'{features,existing}' is distinct from 'true' then raise exception 'Old MAIN must update, preserve base features'; end if;
 if public.buklod_get_client_runtime_config_v2('production','2.0.6','org.mzbministry.buklod','android')->>'update_required' is distinct from 'false' then raise exception 'New MAIN must remain allowed'; end if;
 foreach pkg in array array['org.mzbministry.buklod.classroom','org.mzbministry.buklod.connect','org.mzbministry.buklod.staging','unknown'] loop
  if public.buklod_get_client_runtime_config_v2('production','1.3.4',pkg,'android') is distinct from public.get_client_runtime_config('production','1.3.4') then raise exception 'Non-MAIN affected: %',pkg; end if;
 end loop;
 if public.buklod_get_client_runtime_config_v2('production','1.3.6','org.mzbministry.buklod','web') is distinct from public.get_client_runtime_config('production','1.3.6') then raise exception 'Web affected'; end if;
 if public.buklod_get_client_runtime_config_v2('staging','1.3.6','org.mzbministry.buklod','android') is distinct from public.get_client_runtime_config('staging','1.3.6') then raise exception 'Staging affected'; end if;
end $test$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $test$ begin
 if public.buklod_get_client_runtime_config_v2('production','1.3.6','org.mzbministry.buklod','android')->>'update_required' is distinct from 'false' then raise exception 'Admin recovery broken'; end if;
end $test$;
select set_config('request.jwt.claim.sub','',true);
do $test$ begin
 begin
  perform public.buklod_get_client_runtime_config_v2('production','1.3.6','org.mzbministry.buklod','android');
  raise exception 'Unauthenticated access';
 exception when insufficient_privilege then null; end;
end $test$;
rollback;
do $test$ begin
 if exists(select 1 from private.buklod_package_runtime_policy_v1 where enabled) then raise exception 'Test failed to restore disabled state'; end if;
end $test$;

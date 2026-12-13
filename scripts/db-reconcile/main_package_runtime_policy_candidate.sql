-- Additive MAIN Android update policy; disabled by default. Never change shared floor.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
create table private.buklod_package_runtime_policy_v1 (
 package_name text primary key check(package_name='org.mzbministry.buklod'),
 enabled boolean not null default false,
 minimum_supported_version text not null check(minimum_supported_version ~ '^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$'),
 recommended_version text not null check(recommended_version ~ '^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$'),
 update_message text not null check(length(update_message) between 1 and 500),
 updated_at timestamptz not null default now(),
 check(not public.semver_lt(recommended_version,minimum_supported_version))
);
alter table private.buklod_package_runtime_policy_v1 enable row level security;
revoke all on private.buklod_package_runtime_policy_v1 from public,anon,authenticated,service_role;
insert into private.buklod_package_runtime_policy_v1(package_name,enabled,minimum_supported_version,recommended_version,update_message)
values('org.mzbministry.buklod',false,'2.0.6','2.0.6','May mahalagang update ang BUKLOD Genesis. I-update ang app sa Google Play upang magpatuloy. Hindi kailangang gumawa ng bagong account. Kung hindi pa available ang update sa iyong device, gamitin muna ang BUKLOD Web.');
create function public.buklod_get_client_runtime_config_v2(p_environment text,p_app_version text,p_package text,p_platform text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare
 base jsonb;
 policy private.buklod_package_runtime_policy_v1%rowtype;
 bypass boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 base:=public.get_client_runtime_config(p_environment,p_app_version);
 if base is null or p_environment is distinct from 'production' or p_platform is distinct from 'android'
    or p_package is distinct from 'org.mzbministry.buklod' then return base; end if;
 select * into policy from private.buklod_package_runtime_policy_v1 where package_name=p_package and enabled;
 if not found then return base; end if;
 bypass:=coalesce((base->>'admin_bypass')::boolean,false);
 -- Preserve any stricter shared policy and all original maintenance/pilot/features.
 return base || jsonb_build_object(
  'minimum_supported_version',case when public.semver_lt(base->>'minimum_supported_version',policy.minimum_supported_version) then policy.minimum_supported_version else base->>'minimum_supported_version' end,
  'recommended_version',case when public.semver_lt(base->>'recommended_version',policy.recommended_version) then policy.recommended_version else base->>'recommended_version' end,
  'update_required',not bypass and (coalesce((base->>'update_required')::boolean,false) or public.semver_lt(coalesce(p_app_version,'0.0.0'),policy.minimum_supported_version)),
  'update_recommended',coalesce((base->>'update_recommended')::boolean,false) or public.semver_lt(coalesce(p_app_version,'0.0.0'),policy.recommended_version),
  'update_message',case when coalesce((base->>'update_required')::boolean,false) then base->>'update_message' else policy.update_message end
 );
end $fn$;
revoke all on function public.buklod_get_client_runtime_config_v2(text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.buklod_get_client_runtime_config_v2(text,text,text,text) to authenticated;
do $gate$
begin
 if exists(select 1 from private.buklod_package_runtime_policy_v1 where enabled) then raise exception 'Policy must be disabled'; end if;
 if has_function_privilege('anon','public.buklod_get_client_runtime_config_v2(text,text,text,text)','execute') or not has_function_privilege('authenticated','public.buklod_get_client_runtime_config_v2(text,text,text,text)','execute') or has_table_privilege('authenticated','private.buklod_package_runtime_policy_v1','update') then raise exception 'Policy ACL mismatch'; end if;
end $gate$;
commit;

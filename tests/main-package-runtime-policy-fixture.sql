-- Disposable PostgreSQL only. Simulated legacy RPC contract, no real member data.
create role anon;
create role authenticated;
create role service_role;
create schema private;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.semver_lt(p_left text,p_right text) returns boolean language sql immutable as $$select string_to_array(p_left,'.')::integer[] < string_to_array(p_right,'.')::integer[]$$;
create function public.get_client_runtime_config(p_environment text,p_app_version text) returns jsonb language sql stable as $$
 select jsonb_build_object('environment',p_environment,'minimum_supported_version','1.0.0','recommended_version','1.0.0','update_required',false,'update_recommended',false,'admin_bypass',auth.uid()='00000000-0000-0000-0000-000000000002'::uuid,'maintenance_mode',false,'pilot_access_granted',true,'features',jsonb_build_object('existing',true))$$;

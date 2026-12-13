-- Internal financial referral attribution: service and owner only.
revoke execute on function private.buklod_pf_attach_referral_v2(uuid,text) from public,anon,authenticated;
grant execute on function private.buklod_pf_attach_referral_v2(uuid,text) to service_role;
do $verify$
begin
 if has_function_privilege('anon','private.buklod_pf_attach_referral_v2(uuid,text)','execute')
 or has_function_privilege('authenticated','private.buklod_pf_attach_referral_v2(uuid,text)','execute')
 or not has_function_privilege('service_role','private.buklod_pf_attach_referral_v2(uuid,text)','execute')
 or not has_function_privilege('service_role','public.buklod_pf_attach_referral_service_v2(uuid,text)','execute')
 or md5((select prosrc from pg_proc where oid='private.buklod_pf_attach_referral_v2(uuid,text)'::regprocedure)) <> '93ba22940435021c4ce30b18a4bbe5d5'
 then raise exception 'Referral attribution permission invariant failed'; end if;
end $verify$;
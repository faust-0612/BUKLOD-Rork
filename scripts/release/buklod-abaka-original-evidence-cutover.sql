-- MANUAL VERIFIED RELEASE GATE ONLY: not part of automatic migration chain.
-- Execute only after verified v2 rollout and legacy-client/queue compatibility acceptance.
begin;
do $guard$
begin
 if to_regprocedure('public.complete_my_abc_growth_lesson_v2(uuid,text,jsonb)') is null
 or not has_function_privilege('authenticated','public.complete_my_abc_growth_lesson_v2(uuid,text,jsonb)','execute')
 then raise exception 'Verified v2 backend required'; end if;
end $guard$;
revoke execute on function public.complete_my_abc_growth_lesson_v1(text) from public,anon,authenticated;
do $verify$
begin
 if has_function_privilege('authenticated','public.complete_my_abc_growth_lesson_v1(text)','execute')
 or has_function_privilege('anon','public.complete_my_abc_growth_lesson_v1(text)','execute')
 then raise exception 'Legacy reward bypass still open'; end if;
end $verify$;
commit;

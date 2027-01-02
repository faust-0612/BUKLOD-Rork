-- Metadata assertions for an isolated database after the DEV proposals.
do $$
declare fn regprocedure;
begin
 foreach fn in array array[
   'public.buklod_wall_apply_1384(uuid,uuid,jsonb)'::regprocedure,
   'public.buklod_wall_choices_1384(uuid,uuid[])'::regprocedure,
   'public.buklod_submit_saved_classwork_v1(uuid,uuid,uuid,uuid,timestamptz,text,text)'::regprocedure,
   'public.buklod_offline_mentoring_review_v1(uuid,uuid,text,uuid,uuid[],text,text,timestamptz,timestamptz,timestamptz,boolean,uuid,boolean)'::regprocedure,
   'public.buklod_end_saved_mentoring_v1(uuid,text,timestamptz)'::regprocedure,
   'public.buklod_sync_mentoring_answer_v1(uuid,uuid,uuid,text,uuid,uuid,timestamptz,jsonb,text)'::regprocedure]
 loop
   assert not has_function_privilege('anon',fn,'execute');
   assert has_function_privilege('authenticated',fn,'execute');
 end loop;
 assert has_schema_privilege('service_role','public','usage');
 foreach fn in array array[
   'public.buklod_referral_review_5_v1(uuid,timestamptz)'::regprocedure,
   'public.buklod_referral_week_5_v1(date,timestamptz)'::regprocedure]
 loop
   assert not has_function_privilege('anon',fn,'execute');
   assert not has_function_privilege('authenticated',fn,'execute');
   assert has_function_privilege('service_role',fn,'execute');
   assert (select provolatile='s' from pg_proc where oid=fn);
 end loop;
end $$;

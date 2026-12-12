-- Isolated fixture assertions; never use real member IDs.
begin;
insert into public.profiles(id,full_name,is_active) values
('00000000-0000-0000-0000-000000000001','Fixture member',true),
('00000000-0000-0000-0000-000000000002','Fixture admin',true),
('00000000-0000-0000-0000-000000000003','Fixture official',true),
('00000000-0000-0000-0000-000000000004','Fixture inactive',false);
do $test$ declare x text; begin
 foreach x in array array['buklod_abc_doctrinal_answers','buklod_abc_doctrine_quiz_attempts','buklod_abc_doctrine_reflection_hashes','buklod_abc_doctrine_publication_audit','buklod_abaka_auto_runs','buklod_abaka_auto_cutover_v1'] loop
 if not (select relrowsecurity from pg_class where oid=to_regclass('private.'||x)) or has_table_privilege('authenticated','private.'||x,'select') or has_table_privilege('anon','private.'||x,'select') then raise exception 'Private ACL mismatch: %',x; end if; end loop;
 if exists(select 1 from public.buklod_abc_doctrinal_lessons where published) then raise exception 'Seed unexpectedly published'; end if;
 if public.buklod_abaka_auto_claim_v1()->>'reason' is distinct from 'disabled' then raise exception 'Worker not disabled';end if;
 if has_function_privilege('authenticated','public.buklod_abaka_auto_claim_v1()','execute') then raise exception 'Worker ACL';end if;
end $test$;
-- Fixture-only published lessons with no prerequisite to exercise tier policy.
insert into public.buklod_abc_doctrinal_lessons(lesson_id,series_key,series_title,position,code,title,difficulty,body_blocks,assessment_prompt,assessment_options,published,published_at)
select 'doctrine-9'||lpad(i::text,3,'0'),'fixture-series','Fixture',i,'F','Fixture lesson '||i,case i when 1 then 'foundation' when 2 then 'intermediate' when 3 then 'advanced' else 'deep' end,'[]'::jsonb,'Fixture?',array['A','B','C','D'],true,now() from generate_series(1,5) i;
insert into private.buklod_abc_doctrinal_answers select lesson_id,'A' from public.buklod_abc_doctrinal_lessons where series_key='fixture-series';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $test$
declare r jsonb; i integer; expected integer[]:=array[8,12,18,0,0]; refl text; begin
 for i in 1..5 loop
 refl:='Fixture original reflection with distinct meaningful thoughtful words about everyday learning and practice '||i;
 r:=public.complete_my_abc_doctrinal_lesson_v1('doctrine-9'||lpad(i::text,3,'0'),'A',refl);
 if (r->>'completed')::boolean is distinct from true or (r->>'points')::int is distinct from expected[i] then raise exception 'Tier/cap mismatch %: %',i,r; end if;
 end loop;
 r:=public.complete_my_abc_doctrinal_lesson_v1('doctrine-9001','A','ignored replay');
 if r->>'already_completed' is distinct from 'true' or (r->>'points')::int<>8 then raise exception 'Replay mismatch';end if;
 if (select count(*) from public.buklod_points_ledger)<>3 or (select sum(points) from public.buklod_points_ledger)<>38 then raise exception 'Duplicate/cap settlement mismatch';end if;
 if (select base_points from public.buklod_point_rules where activity_type='abc_growth_lesson')<>8 or (select max_points_per_event from public.buklod_point_rules where activity_type='abc_growth_lesson')<>8 then raise exception 'Original policy changed';end if;
end $test$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $test$ begin
 if (public.complete_my_abc_doctrinal_lesson_v1('doctrine-9001','A','Fixture original reflection with distinct meaningful thoughtful words about everyday learning and practice') ->>'points')::int<>0 then raise exception 'Official reward exclusion failed';end if;
end $test$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $test$ begin
 begin perform public.complete_my_abc_doctrinal_lesson_v1('doctrine-9001','A','fixture');raise exception 'Inactive user allowed'; exception when insufficient_privilege then null; end;
end $test$;
rollback;

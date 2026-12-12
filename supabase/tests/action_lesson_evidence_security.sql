-- Run after action-tracker-disposable-20261201.sql and the Action Tracker migration and standby candidate.
-- All source rows and access decisions below are fictional.
create table public.learning_tracks(id uuid, status text);
create table public.learning_lessons(id uuid,track_id uuid,lesson_number integer,content_ready boolean);
create table public.track_enrollments(id uuid,user_id uuid,track_id uuid,status text);
create table public.lesson_progress(id uuid,user_id uuid,lesson_id uuid,enrollment_id uuid);
create table public.member_lesson_attempts(enrollment_id uuid,user_id uuid,lesson_id uuid,review_status text,reset_at timestamptz,is_active_attempt boolean);
create function public.buklod_user_is_active_scope_member(uuid,uuid) returns boolean language sql as $$select exists(select 1 from public.buklod_scope_memberships where scope_id=$1 and user_id=$2 and membership_status='ACTIVE')$$;
create function public.buklod_formation_track_stage_code(uuid) returns int language sql as $$select 101$$;
create function public.buklod_formation_engine_v2_enabled() returns boolean language sql as $$select true$$;
create function public.can_access_formation_lesson_v1(uuid) returns jsonb language sql as $$select jsonb_build_object('allowed',current_setting('test.allowed')='yes')$$;
create function public.get_my_formation_track_lesson_status(uuid) returns table(lesson_id uuid,lesson_number int,official_status text) language sql as $$select l.id,l.lesson_number,'draft'::text from public.learning_lessons l where l.track_id=$1$$;
create function pg_temp.assert_evidence(expected text, ref uuid default null) returns void language plpgsql as $$
declare page jsonb:=public.buklod_action_my_tasks_v1(0,'all'); actual jsonb;
begin
 actual:=page->'tasks'->0->'lesson_evidence';
 if actual is distinct from jsonb_build_object('status',expected,'evidence_ref',ref)
 or page->'tasks'->0->>'status' <> 'open' then raise exception 'Expected %, received %',expected,page; end if;
end $$;
do $$
declare learner uuid:='00000000-0000-0000-0000-000000000012'; scope uuid:='00000000-0000-0000-0000-000000000003';
 lesson uuid:=gen_random_uuid(); track uuid:=gen_random_uuid(); enrollment uuid:=gen_random_uuid(); progress uuid:=gen_random_uuid(); approval uuid:=gen_random_uuid();
begin
 perform set_config('test.allowed','yes',false);
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
 set local role authenticated;
 if public.buklod_action_assign_v1(scope,array[learner],'Lesson','Synthetic','faith','faith-lesson:'||lesson,current_date)->>'created' <> '1'
    or public.buklod_action_assign_v1(scope,array[learner],'Lesson','Synthetic','faith','faith-lesson:'||lesson,current_date)->>'existing' <> '1'
 then raise exception 'Lesson assignment or replay mismatch'; end if;
 reset role;
 perform set_config('request.jwt.claim.sub',learner::text,false);
 if not has_function_privilege('authenticated','public.buklod_action_my_tasks_v1(integer,text)','execute')
    or has_table_privilege('authenticated','private.buklod_action_lesson_evidence_control_v1','UPDATE')
 then raise exception 'legacy grant or switch boundary changed'; end if;
 set local role authenticated;
 if (public.buklod_action_my_tasks_v1(0,'all')->'tasks'->0) ? 'lesson_evidence'
    or public.buklod_action_my_tasks_v1(0,'all')->'tasks'->0->>'status' <> 'open'
 then raise exception 'standby changed the personal task response'; end if;
 reset role;
 update private.buklod_action_lesson_evidence_control_v1 set enabled=true where singleton;
 insert into public.learning_tracks values(track,'published');
 insert into public.learning_lessons values(lesson,track,1,true);
 insert into public.track_enrollments values(enrollment,learner,track,'active');
 perform pg_temp.assert_evidence('absent');
 insert into public.lesson_progress values(progress,learner,lesson,enrollment);
 insert into public.buklod_scope_formation_approvals_v2(id,scope_id,learner_id,item_id,item_kind,status)
 values(gen_random_uuid(),gen_random_uuid(),learner,progress,'LESSON','APPROVED');
 perform pg_temp.assert_evidence('absent');
 insert into public.buklod_scope_formation_approvals_v2(id,scope_id,learner_id,item_id,item_kind,status)
 values(approval,scope,learner,progress,'LESSON','PENDING');
 perform pg_temp.assert_evidence('pending',approval);
 update public.buklod_scope_formation_approvals_v2 set status='REJECTED' where id=approval;
 perform pg_temp.assert_evidence('rejected',approval);
 update public.buklod_scope_formation_approvals_v2 set status='APPROVED' where id=approval;
 perform pg_temp.assert_evidence('unavailable');
 insert into public.member_lesson_attempts values(enrollment,learner,lesson,'approved',null,true);
 set local role authenticated;
 perform pg_temp.assert_evidence('approved',approval);
 reset role;
 insert into public.learning_lessons values(gen_random_uuid(),track,1,true);
 update public.learning_lessons set lesson_number=2 where id=lesson;
 perform pg_temp.assert_evidence('unavailable');
 update public.learning_lessons set lesson_number=1 where id=lesson;
 update public.track_enrollments set status='inactive';
 perform pg_temp.assert_evidence('unavailable');
 update public.track_enrollments set status='active';
 update private.buklod_action_tasks_v1 set source_ref='faith-lesson:invalid';
 perform pg_temp.assert_evidence('unavailable');
 update private.buklod_action_tasks_v1 set source_ref='faith-lesson:'||lesson;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
 if (public.buklod_action_dashboard_v1('00000000-0000-0000-0000-000000000001',0,'all')->'tasks'->0) ? 'lesson_evidence'
 then raise exception 'workspace dashboard disclosed personal evidence'; end if;
 perform set_config('request.jwt.claim.sub',learner::text,false);
 update public.member_lesson_attempts set reset_at=now();
 perform pg_temp.assert_evidence('revoked',approval);
 insert into public.member_lesson_attempts values(enrollment,learner,lesson,'approved',null,true);
 perform pg_temp.assert_evidence('ambiguous');
 perform set_config('test.allowed','no',false);
 perform pg_temp.assert_evidence('unavailable');
 perform set_config('test.allowed','yes',false);
 alter table public.member_lesson_attempts rename to temporarily_unavailable_attempts;
 perform pg_temp.assert_evidence('unavailable');
 alter table public.temporarily_unavailable_attempts rename to member_lesson_attempts;
 update public.buklod_user_preferences set show_faith_content=false where user_id=learner;
 perform pg_temp.assert_evidence('unavailable');
 if has_function_privilege('authenticated','private.buklod_action_lesson_evidence_v1(uuid,uuid,text)','execute')
 or has_function_privilege('anon','public.buklod_action_my_tasks_v1(integer,text)','execute') then raise exception 'unexpected execute privilege'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000013',false);
 set local role authenticated;
 if public.buklod_action_my_tasks_v1(0,'all')->'tasks' <> '[]'::jsonb then raise exception 'cross-owner result'; end if;
 reset role;
 update private.buklod_action_lesson_evidence_control_v1 set enabled=false where singleton;
 perform set_config('request.jwt.claim.sub',learner::text,false);
 if (public.buklod_action_my_tasks_v1(0,'all')->'tasks'->0) ? 'lesson_evidence'
 then raise exception 'rollback did not restore the prior response'; end if;
end $$;

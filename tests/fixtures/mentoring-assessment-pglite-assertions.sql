-- Run actual candidate SQL against the disposable fixture. No real data or network.
-- First confirm the original cutover is disabled and legacy writes work.
do $off$
declare r uuid;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
 perform set_config('fixture.scope','00000000-0000-4000-8000-000000000010',false);
 r:=public.fixture_submit('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000050','["one","two","three","four"]','disabled switch synthetic response');
 if r is null or exists(select 1 from private.buklod_mentoring_response_bindings_v1) then raise exception 'Disabled path unexpectedly bound'; end if;
end; $off$;
-- Test downstream AFTER trigger ordering (model of existing cluster enqueue).
create function public.fixture_approval_enqueue() returns trigger language plpgsql as $enqueue$
begin
 if exists(select 1 from private.buklod_mentoring_assessment_cutover_v1 where enabled)
 and not exists(select 1 from private.buklod_mentoring_response_bindings_v1 b where b.kind='canonical' and b.source_id=new.id and b.user_id=new.user_id and b.bound_at=new.submitted_at)
 then raise exception 'Approval enqueue before persisted binding'; end if;
 return new;
end; $enqueue$;
create trigger buklod_enqueue_lesson_cluster_approval_trg after insert or update on public.learning_lesson_responses for each row execute function public.fixture_approval_enqueue();
update private.buklod_mentoring_assessment_cutover_v1 set enabled=true,activated_at=now()-interval '2 hours';
do $upsert$
declare first_id uuid; actual_id uuid; n int;
begin
 select id into first_id from public.learning_lesson_responses where user_id='00000000-0000-4000-8000-000000000001';
 actual_id:=public.fixture_submit('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000050','["revised one","two","three","four"]','revised synthetic response only');
 if actual_id is distinct from first_id then raise exception 'UPSERT changed row identity'; end if;
 select count(*) into n from private.buklod_mentoring_response_bindings_v1;
 if n<>1 then raise exception 'Orphan or duplicate binding: %',n; end if;
 if not exists(select 1 from private.buklod_mentoring_response_bindings_v1 b join public.learning_lesson_responses r on r.id=b.source_id where b.source_id=actual_id and b.mode='mentored' and b.response_digest=private.buklod_timed_response_digest_v1(r.id,r.question_answers,r.reflection_text,r.submitted_at)) then raise exception 'Persisted digest missing'; end if;
 -- Normal completion is permitted after exact receipt, wrong enrollment is not.
 insert into public.lesson_progress(user_id,lesson_id,enrollment_id,submitted_for_validation_at) values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000050',now());
 begin
 insert into public.lesson_progress(user_id,lesson_id,enrollment_id,submitted_for_validation_at) values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000099',now());
 raise exception 'Wrong enrollment accepted';
 exception when insufficient_privilege then null;end;
 -- No unauthorized scope or direct identity change.
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
 begin
 perform public.fixture_submit('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000050','["one","two","three","four"]','unauthorized synthetic response');
 raise exception 'Unauthorized response accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
 begin
 update public.learning_lesson_responses set user_id='00000000-0000-4000-8000-000000000003' where id=first_id;
 raise exception 'Identity reassignment accepted';
 exception when insufficient_privilege then null;end;
end; $upsert$;
do $release$
declare r uuid;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
 insert into public.mentoring_release_submissions(user_id,release_id,question_answers,reflection_text,response_text,submitted_at,status)
 values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000031','["one","two","three","four"]','synthetic reflection','synthetic reflection',now(),'pending_admin') returning id into r;
 update public.mentoring_release_submissions set status='approved' where id=r;
 if not exists(select 1 from private.buklod_mentoring_response_bindings_v1 b where b.kind='release' and b.source_id=r and b.mode='independent') then raise exception 'Exempt release binding missing';end if;
 if has_table_privilege('authenticated','private.buklod_mentoring_response_bindings_v1','SELECT') or has_function_privilege('anon','public.buklod_my_mentoring_assessment_access_v1(uuid,text,uuid)','EXECUTE') then raise exception 'Private access unexpectedly granted'; end if;
end; $release$;

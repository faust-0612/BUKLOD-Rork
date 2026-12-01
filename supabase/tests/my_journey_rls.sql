-- Transactional isolation fixture; run only on an isolated migrated QA database.
begin;
insert into auth.users(id) values ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11'),('7f830ddc-3894-4df4-8cae-bd7efb1a4e12');
set local role authenticated;
select set_config('request.jwt.claim.sub','7f830ddc-3894-4df4-8cae-bd7efb1a4e11',true);
insert into public.buklod_my_journey(kind,title,body) values ('journal','A private','fixture');
do $$ begin
 if (select count(*) from public.buklod_my_journey)<>1 then raise exception 'Own read failed'; end if;
 begin
 insert into public.buklod_my_journey(user_id,kind,title,body) values ('7f830ddc-3894-4df4-8cae-bd7efb1a4e12','journal','B','forbidden');
 raise exception 'Cross-account insert succeeded';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','7f830ddc-3894-4df4-8cae-bd7efb1a4e12',true);
do $$ begin
 if exists(select 1 from public.buklod_my_journey) then raise exception 'Cross-account read succeeded'; end if;
 delete from public.buklod_my_journey where title='A private';
 if found then raise exception 'Cross-account delete succeeded'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform 1 from public.buklod_my_journey; raise exception 'Anonymous read succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Fictional source records for A and B; incomplete reading must not import.
insert into public.daily_bible_submissions(user_id,answer_text,question_answers,submitted_at) values
 ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11','A original','{"one":"A answer"}',now()),
 ('7f830ddc-3894-4df4-8cae-bd7efb1a4e12','B confidential','{}',now()),
 ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11','Draft only','{}',null);
insert into public.reflections(user_id,reflection_text,application_text) values ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11','My reflection','My application');
insert into public.bible_reading_sessions(user_id,book_no,chapter_no,translation_code,completed_at) values ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11',1,1,'ASD',now());
insert into public.mentor_teaching_sessions(mentor_id,mentor_notes,status,session_date) values ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11','My notes','submitted',current_date);
insert into public.attendance_records(user_id,status,checked_in_at) values ('7f830ddc-3894-4df4-8cae-bd7efb1a4e11','present',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','7f830ddc-3894-4df4-8cae-bd7efb1a4e11',true);
do $capture$
declare me uuid:='7f830ddc-3894-4df4-8cae-bd7efb1a4e11'; other_id uuid:='7f830ddc-3894-4df4-8cae-bd7efb1a4e12';
begin
 begin
  perform public.buklod_my_journey_capture(other_id);
  raise exception 'Stale account capture accepted';
 exception when insufficient_privilege then null; end;
 perform public.buklod_my_journey_capture(me);
 perform public.buklod_my_journey_capture(me);
 if (select count(*) from public.buklod_my_journey where source_key is not null)<>5 then raise exception 'Expected five deduplicated source copies'; end if;
 if exists(select 1 from public.buklod_my_journey where body like '%B confidential%' or body like '%Draft only%') then raise exception 'Wrong source copied'; end if;
 if not exists(select 1 from public.buklod_my_journey where body like '%A original%' and body like '%A answer%') then raise exception 'Source evidence not retained'; end if;
end
$capture$;
reset role;
set local role service_role;
insert into public.buklod_government_feed_snapshot(id,payload) values(1,'{"ok":true,"items":[]}');
reset role;
set local role authenticated;
do $snapshot$
begin
 begin perform 1 from public.buklod_government_feed_snapshot; raise exception 'Client snapshot read granted'; exception when insufficient_privilege then null; end;
 begin update public.buklod_government_feed_snapshot set payload='{}'; raise exception 'Client snapshot write granted'; exception when insufficient_privilege then null; end;
end
$snapshot$;
reset role;
rollback;

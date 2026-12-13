-- Phase A: verified v2 backend and client before legacy cutover. No raw answers stored.
create table if not exists private.buklod_abaka_original_evidence_v2 (
 user_id uuid not null, lesson_id text not null, homework_hash text not null,
 verified_at timestamptz not null default now(), primary key(user_id,lesson_id), unique(user_id,homework_hash)
);
alter table private.buklod_abaka_original_evidence_v2 enable row level security;
revoke all on private.buklod_abaka_original_evidence_v2 from public,anon,authenticated,service_role;
create or replace function private.buklod_abaka_original_required_blocks_v2(p_lesson_id text)
returns text[] language sql immutable set search_path='' as $blocks$
 select t.keys from (values
    ('prelim-01',array['b004','b005','b006','b007','b008']::text[]),
    ('prelim-02',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-01',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-02',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-03',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-04',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-05',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-06',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-07',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-08',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-09',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-10',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-11',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-12',array['b005','b006','b007','b008','b009']::text[]),
    ('lesson-13',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-14',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-15',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-16',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-17',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-18',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-19',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-20',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-21',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-22',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-23',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-24',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-25',array['b004','b005','b006','b007','b008']::text[]),
    ('lesson-26',array['b004','b005','b006','b007','b008']::text[])
 ) as t(id,keys) where t.id=p_lesson_id;
$blocks$;
revoke all on function private.buklod_abaka_original_required_blocks_v2(text) from public,anon,authenticated,service_role;
create or replace function public.complete_my_abc_growth_lesson_v2(p_expected_user uuid,p_lesson_id text,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path='' as $evidence$
declare
 v_actor uuid:=(select auth.uid()); v_lesson text:=lower(trim(coalesce(p_lesson_id,'')));
 v_keys text[]; v_key text; v_answer text; v_homework text; v_hash text; v_result jsonb;
begin
 if v_actor is null or v_actor is distinct from p_expected_user then
  raise exception 'Original account required' using errcode='42501';
 end if;
 if not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active and p.user_deactivated_at is null)
    or private.buklod_is_platform_official_v1(v_actor) then
  raise exception 'Active member account required' using errcode='42501';
 end if;
 v_keys:=private.buklod_abaka_original_required_blocks_v2(v_lesson);
 if v_keys is null then raise exception 'Invalid original ABAKA lesson' using errcode='22023'; end if;
 if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then raise exception 'Fresh snapshot required' using errcode='40001'; end if;
 perform pg_advisory_xact_lock(hashtextextended('buklod:abaka-original:'||v_actor::text,0));
 -- Preserve historical and already-confirmed completions, including lost acknowledgments.
 if exists(select 1 from public.buklod_abc_growth_progress where user_id=v_actor and lesson_id=v_lesson) then
  return public.complete_my_abc_growth_lesson_v1(v_lesson);
 end if;
 if p_answers is null or jsonb_typeof(p_answers)<>'object' or octet_length(p_answers::text)>24000 then
  raise exception 'Complete the saved lesson answers first' using errcode='22023';
 end if;
 if (select count(*) from jsonb_object_keys(p_answers))<>cardinality(v_keys) then
  raise exception 'All five lesson answers are required' using errcode='22023';
 end if;
 foreach v_key in array v_keys loop
  if jsonb_typeof(p_answers->v_key) is distinct from 'string' then raise exception 'All lesson answers are required' using errcode='22023'; end if;
  v_answer:=btrim(regexp_replace(p_answers->>v_key,'\s+',' ','g'));
  if length(v_answer)>2000 or v_answer !~ '[[:alnum:]]' then raise exception 'Provide an answer to every question' using errcode='22023'; end if;
 end loop;
 v_homework:=btrim(regexp_replace(p_answers->>v_keys[cardinality(v_keys)],'\s+',' ','g'));
 if length(v_homework)<20 or (select count(distinct lower(w)) from regexp_split_to_table(v_homework,'\s+') t(w) where w~'[[:alnum:]]')<4 then
  raise exception 'Write your own application: at least 20 characters and four distinct words' using errcode='22023';
 end if;
 v_hash:=md5(v_actor::text||':'||lower(regexp_replace(v_homework,'[^[:alnum:]]+','','g')));
 if exists(select 1 from private.buklod_abaka_original_evidence_v2 where user_id=v_actor and homework_hash=v_hash and lesson_id<>v_lesson) then
  raise exception 'Use your own new application for this lesson' using errcode='22023';
 end if;
 v_result:=public.complete_my_abc_growth_lesson_v1(v_lesson);
 if coalesce((v_result->>'completed')::boolean,false) is not true then raise exception 'Lesson completion was not confirmed'; end if;
 insert into private.buklod_abaka_original_evidence_v2(user_id,lesson_id,homework_hash)
 values(v_actor,v_lesson,v_hash) on conflict(user_id,lesson_id) do nothing;
 return v_result;
end;
$evidence$;
revoke all on function public.complete_my_abc_growth_lesson_v2(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.complete_my_abc_growth_lesson_v2(uuid,text,jsonb) to authenticated;
-- v1 remains callable until verified-client cutover. Phase A alone does not close legacy bypass.

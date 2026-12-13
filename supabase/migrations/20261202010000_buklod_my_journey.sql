-- Private, season-independent notebook. No writes to source activities.
begin;
create table public.buklod_my_journey (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(),
 kind text not null check (kind in ('journal','reflection','prayer','goal','milestone','bible','kl','teaching','attendance')),
 title text not null check (char_length(title) between 1 and 240),
 body text not null check (octet_length(body)<=1048576),
 occurred_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 source_key text,
 primary key(user_id,id),
 unique(user_id,source_key)
);
alter table public.buklod_my_journey enable row level security;
revoke all on public.buklod_my_journey from public,anon,authenticated;
grant select,insert,delete on public.buklod_my_journey to authenticated;
create policy journey_read_own on public.buklod_my_journey for select to authenticated using ((select auth.uid())=user_id);
create policy journey_insert_own on public.buklod_my_journey for insert to authenticated with check ((select auth.uid())=user_id);
create policy journey_delete_manual on public.buklod_my_journey for delete to authenticated using ((select auth.uid())=user_id and source_key is null);
create index buklod_my_journey_timeline on public.buklod_my_journey(user_id,occurred_at desc,id desc);

-- Invoker retains original source RLS. Copies only the current member's own records;
-- no reviewer notes, other participants, photos, grade metadata or organization secrets.
-- Repeated imports are idempotent; existing copies remain if source content is edited.
create function public.buklod_my_journey_capture(p_expected_user uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare me uuid := auth.uid();
begin
 if me is null or me is distinct from p_expected_user then raise exception 'Authentication required' using errcode='42501'; end if;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'bible','Bible submission',concat_ws(E'\n\n',nullif(answer_text,''),question_answers::text),
 coalesce(submitted_at,created_at,now()),'daily_bible:'||id::text
 from public.daily_bible_submissions where user_id=me and submitted_at is not null
 on conflict(user_id,source_key) do nothing;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'reflection','Submitted reflection',concat_ws(E'\n\n',nullif(reflection_text,''),nullif(application_text,'')),coalesce(created_at,now()),'reflection:'||id::text
 from public.reflections where user_id=me
 on conflict(user_id,source_key) do nothing;
 -- KL source tables are not granted to authenticated; use a separately reviewed adapter later.
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'bible','Bible reading completed',concat('Book ',book_no,', chapter ',chapter_no,' · ',translation_code),completed_at,'bible_read:'||id::text
 from public.bible_reading_sessions where user_id=me and completed_at is not null
 on conflict(user_id,source_key) do nothing;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'teaching','Teaching session',concat_ws(E'\n\n',mentor_notes,'Status at capture: '||status),
 coalesce(session_date::timestamp at time zone 'Asia/Manila',created_at,now()),'teaching:'||id::text
 from public.mentor_teaching_sessions where mentor_id=me
 on conflict(user_id,source_key) do nothing;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'attendance','Attendance record',concat('Status at capture: ',status),coalesce(checked_in_at,created_at,now()),'attendance:'||id::text
 from public.attendance_records where user_id=me
 on conflict(user_id,source_key) do nothing;
end $$;
revoke all on function public.buklod_my_journey_capture(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_journey_capture(uuid) to authenticated;
commit;

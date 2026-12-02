-- Member-only history adapter. No direct access granted to restricted KL tables.
create or replace function private.buklod_my_journey_capture_kl(p_expected_user uuid) returns void
language plpgsql security definer set search_path='' as $kl$
declare me uuid := auth.uid();
begin
 if me is null or me is distinct from p_expected_user then raise exception 'Authentication required' using errcode='42501'; end if;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'kl','KL chapter completed',concat('Season ',e.season_number,', chapter ',e.episode_number,': ',e.title),s.completed_at,'kl_read:'||s.episode_id::text
 from public.kl_reading_sessions s join public.kl_episodes e on e.id=s.episode_id
 where s.user_id=me and s.completed_at is not null and e.status='approved' and e.release_at<=now()
 on conflict(user_id,source_key) do nothing;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'kl','KL chapter comment',c.body,c.created_at,'kl_comment:'||c.id::text
 from public.kl_episode_comments c join public.kl_episodes e on e.id=c.episode_id
 where c.author_id=me and c.deleted_at is null and c.body is not null and e.status='approved' and e.release_at<=now()
 on conflict(user_id,source_key) do nothing;
 insert into public.buklod_my_journey(user_id,kind,title,body,occurred_at,source_key)
 select me,'kl','KL quiz submitted',concat('Season ',e.season_number,', chapter ',e.episode_number,': ',e.title),a.submitted_at,'kl_quiz:'||a.id::text
 from public.kl_quiz_attempts a join public.kl_episodes e on e.id=a.episode_id
 where a.user_id=me and a.submitted_at is not null and e.status='approved' and e.release_at<=now()
 on conflict(user_id,source_key) do nothing;
end $kl$;
revoke all on function private.buklod_my_journey_capture_kl(uuid) from public,anon,authenticated;
grant execute on function private.buklod_my_journey_capture_kl(uuid) to authenticated;
create or replace function public.buklod_my_journey_capture(p_expected_user uuid) returns void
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
 perform private.buklod_my_journey_capture_kl(me);
end $$;
revoke all on function public.buklod_my_journey_capture(uuid) from public,anon,authenticated;
grant execute on function public.buklod_my_journey_capture(uuid) to authenticated;
notify pgrst, 'reload schema';

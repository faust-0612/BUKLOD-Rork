-- Endless ABaKa: service-only draft queue. Never changes publication or BP rules.
-- Install only after the existing ABaKa authoring migrations and Bible corpus.
-- Fail closed until explicit worker cutover; no automatic publication.
create table if not exists private.buklod_abaka_auto_cutover_v1(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
alter table private.buklod_abaka_auto_cutover_v1 enable row level security;
revoke all on private.buklod_abaka_auto_cutover_v1 from public,anon,authenticated,service_role;
insert into private.buklod_abaka_auto_cutover_v1(singleton,enabled) values(true,false) on conflict(singleton) do nothing;
create table if not exists private.buklod_abaka_auto_runs (
 day_key date primary key,
 status text not null check(status in ('running','failed','done')),
 attempts integer not null check(attempts between 1 and 3),
 lease_token uuid not null,
 lease_until timestamptz not null,
 position integer not null,
 book_no integer not null,
 chapter_no integer not null,
 difficulty text not null check(difficulty in ('intermediate','advanced','deep')),
 lesson_id text references public.buklod_abc_doctrinal_lessons(lesson_id),
 failure_code text,
 updated_at timestamptz not null default now()
);
alter table private.buklod_abaka_auto_runs enable row level security;
revoke all on private.buklod_abaka_auto_runs from public,anon,authenticated,service_role;

create or replace function public.buklod_abaka_auto_claim_v1()
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 d date := timezone('Asia/Manila',now())::date;
 r private.buklod_abaka_auto_runs%rowtype;
 p integer; b integer; c integer; n integer; level text; source jsonb; recent jsonb;
begin
 if not exists(select 1 from private.buklod_abaka_auto_cutover_v1 where singleton and enabled) then return jsonb_build_object('status','skipped','reason','disabled'); end if;
 perform pg_catalog.pg_advisory_xact_lock(4204,20261124);
 select * into r from private.buklod_abaka_auto_runs where day_key=d;
 if found and (r.status='done' or r.attempts>=3 or (r.status='running' and r.lease_until>now())) then
   return jsonb_build_object('status','skipped','reason','daily_limit_or_active');
 end if;
 if (select count(*) from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study' and not published
     and not exists(select 1 from private.buklod_abc_doctrine_publication_audit a where a.lesson_id=buklod_abc_doctrinal_lessons.lesson_id and a.action='publish')) >= 14 then
   return jsonb_build_object('status','skipped','reason','review_backlog');
 end if;
 select coalesce(max(position),0)+1 into p from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study';
 select count(*) into n from (select distinct book_no,chapter_no from public.bible_verses where translation_code='KJV' and book_no between 1 and 66) q;
 if n<1000 then raise exception 'Bible corpus incomplete'; end if;
 select book_no,chapter_no into b,c from
 (select distinct book_no,chapter_no from public.bible_verses where translation_code='KJV' and book_no between 1 and 66) q
 order by case when book_no>=40 then 0 else 1 end,book_no,chapter_no
 offset ((p-1)%n) limit 1;
 level := case when p<=12 then 'intermediate' when p<=36 then 'advanced' else 'deep' end;
 select jsonb_agg(jsonb_build_object('verse',verse_no,'text',verse_text) order by verse_no) into source
 from public.bible_verses where translation_code='KJV' and book_no=b and chapter_no=c;
 select coalesce(jsonb_agg(title),'[]'::jsonb) into recent from
 (select title from public.buklod_abc_doctrinal_lessons order by created_at desc,lesson_id desc limit 150) q;
 insert into private.buklod_abaka_auto_runs(day_key,status,attempts,lease_token,lease_until,position,book_no,chapter_no,difficulty)
 values(d,'running',1,pg_catalog.gen_random_uuid(),now()+interval '5 minutes',p,b,c,level)
 on conflict(day_key) do update set status='running',attempts=buklod_abaka_auto_runs.attempts+1,
 lease_token=excluded.lease_token,lease_until=excluded.lease_until,position=excluded.position,book_no=excluded.book_no,
 chapter_no=excluded.chapter_no,difficulty=excluded.difficulty,failure_code=null,updated_at=now()
 returning * into r;
 return jsonb_build_object('status','claimed','day',d,'token',r.lease_token,'position',p,'book',b,'chapter',c,
 'difficulty',level,'cycle',1+(p-1)/n,'verses',source,'recent_titles',recent);
end $fn$;

create or replace function public.buklod_abaka_auto_fail_v1(p_day date,p_token uuid,p_code text)
returns void language plpgsql security definer set search_path='' as $fn$
begin
 update private.buklod_abaka_auto_runs set status='failed',failure_code=left(coalesce(p_code,'worker_error'),80),updated_at=now()
 where day_key=p_day and lease_token=p_token and status='running';
end $fn$;

create or replace function public.buklod_abaka_auto_save_v1(p_day date,p_token uuid,p_draft jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 r private.buklod_abaka_auto_runs%rowtype;
 id text; num text; prereq text; title_text text; question_text text; opts text[];
 blocks jsonb; ref jsonb; body_text text; answer text;
begin
 if not exists(select 1 from private.buklod_abaka_auto_cutover_v1 where singleton and enabled) then raise exception 'ABAKA draft worker disabled'; end if;
 perform pg_catalog.pg_advisory_xact_lock(4204,20261124);
 select * into r from private.buklod_abaka_auto_runs where day_key=p_day and lease_token=p_token for update;
 if not found then raise exception 'Invalid lease'; end if;
 if r.status='done' then return jsonb_build_object('status','saved','lesson_id',r.lesson_id,'reused',true); end if;
 if r.status<>'running' or r.lease_until<=now() then raise exception 'Expired lease'; end if;
 if r.position<>(select coalesce(max(position),0)+1 from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study') then
   raise exception 'Curriculum changed; retry with fresh lease';
 end if;
 title_text:=trim(coalesce(p_draft->>'title','')); question_text:=trim(coalesce(p_draft->>'question',''));
 blocks:=p_draft->'blocks'; answer:=p_draft->>'correct';
 if char_length(title_text) not between 8 and 160 or char_length(question_text) not between 20 and 600
 or coalesce(answer,'') not in ('A','B','C','D') or jsonb_typeof(blocks) is distinct from 'array'
 or jsonb_typeof(p_draft->'options') is distinct from 'array' then raise exception 'Invalid draft shape'; end if;
 if jsonb_array_length(blocks) not between 3 and 8 or length(blocks::text)>30000 then raise exception 'Invalid study blocks'; end if;
 select array_agg(trim(v) order by ord) into opts from jsonb_array_elements_text(p_draft->'options') with ordinality t(v,ord);
 if coalesce(cardinality(opts),0)<>4 or (select count(distinct lower(x)) from unnest(opts) x)<>4
 or exists(select 1 from unnest(opts) x where length(x) not between 5 and 250) then raise exception 'Invalid answer choices'; end if;
 if exists(select 1 from jsonb_array_elements(blocks) x where coalesce(x->>'kind','') not in ('heading','body','homework','notes','memory')
 or length(trim(coalesce(x->>'text',''))) not between 12 and 5000) then raise exception 'Invalid block'; end if;
 if not exists(select 1 from jsonb_array_elements(blocks) x where x->>'kind'='homework')
 or not exists(select 1 from jsonb_array_elements(blocks) x where x->>'kind'='body' and length(x->>'text')>=120 and jsonb_typeof(x->'refs')='array' and jsonb_array_length(x->'refs')>0)
 then raise exception 'Missing teaching or reflection'; end if;
 for ref in select z from jsonb_array_elements(blocks) x cross join lateral jsonb_array_elements(coalesce(x->'refs','[]'::jsonb)) z loop
   if (ref->>'bookNo')::integer is distinct from r.book_no or (ref->>'chapter')::integer is distinct from r.chapter_no
   or coalesce(ref->>'label','')='' or ref ? 'endVerse'
   or not exists(select 1 from public.bible_verses where translation_code='KJV' and book_no=r.book_no and chapter_no=r.chapter_no and verse_no=(ref->>'verse')::integer)
   then raise exception 'Unverified Bible reference'; end if;
 end loop;
 select string_agg(lower(regexp_replace(x->>'text','[^[:alnum:]]','','g')),' ' order by ord) into body_text
 from jsonb_array_elements(blocks) with ordinality t(x,ord) where x->>'kind'='body';
 if exists(select 1 from public.buklod_abc_doctrinal_lessons l
 where lower(regexp_replace(l.title,'[^[:alnum:]]','','g'))=lower(regexp_replace(title_text,'[^[:alnum:]]','','g'))
 or (select string_agg(lower(regexp_replace(x->>'text','[^[:alnum:]]','','g')),' ' order by ord)
 from jsonb_array_elements(l.body_blocks) with ordinality t(x,ord) where x->>'kind'='body')=body_text)
 then raise exception 'Duplicate doctrinal lesson'; end if;
 select lesson_id into prereq from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study' order by position desc limit 1;
 if prereq is null then
   select lesson_id into prereq from public.buklod_abc_doctrinal_lessons where published order by split_part(lesson_id,'-',2)::numeric desc limit 1;
 end if;
 prereq:=coalesce(prereq,'lesson-26');
 loop
   num:=nextval('private.buklod_abc_doctrine_id_seq'::regclass)::text;
   id:='doctrine-'||lpad(num,greatest(4,length(num)),'0');
   exit when not exists(select 1 from public.buklod_abc_doctrinal_lessons where lesson_id=id);
 end loop;
 insert into public.buklod_abc_doctrinal_lessons(lesson_id,series_key,series_title,position,code,title,difficulty,prerequisite_id,body_blocks,assessment_prompt,assessment_options,published)
 values(id,'endless-scripture-study','Patuloy na Pag-aaral ng Kasulatan',r.position,'AB · '||r.position,title_text,r.difficulty,prereq,blocks,question_text,opts,false);
 insert into private.buklod_abc_doctrinal_answers(lesson_id,correct_option) values(id,answer);
 update private.buklod_abaka_auto_runs set status='done',lesson_id=id,updated_at=now() where day_key=p_day;
 return jsonb_build_object('status','saved','lesson_id',id,'published',false);
end $fn$;
revoke all on function public.buklod_abaka_auto_claim_v1() from public,anon,authenticated;
revoke all on function public.buklod_abaka_auto_fail_v1(date,uuid,text) from public,anon,authenticated;
revoke all on function public.buklod_abaka_auto_save_v1(date,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.buklod_abaka_auto_claim_v1() to service_role;
grant execute on function public.buklod_abaka_auto_fail_v1(date,uuid,text) to service_role;
grant execute on function public.buklod_abaka_auto_save_v1(date,uuid,jsonb) to service_role;

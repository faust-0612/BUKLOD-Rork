-- Ownership survives entitlement changes. Check live permissions also, on
-- every read and mutation, including release through the legacy gradebook.
create function private.buklod_classroom_active_grade_owner_v1(p_room uuid,p_release boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from public.buklod_education_classrooms c
   join public.profiles p on p.id=c.faculty_user_id and p.is_active is true and p.user_deactivated_at is null
   join public.buklod_education_classroom_faculty f on f.classroom_id=c.id and f.faculty_user_id=p.id
     and upper(f.status)='ACTIVE' and f.ended_at is null
   where c.id=p_room and c.status='ACTIVE' and c.faculty_user_id=auth.uid()
     and public.buklod_is_active_faculty_focus_user_v1(p.id)
     and public.buklod_education_faculty_has_permission_v2(c.id,'MANAGE_GRADEBOOK',p.id)
     and (not p_release or public.buklod_education_faculty_has_permission_v2(c.id,'RELEASE_GRADES',p.id))
 )
$$;
revoke all on function private.buklod_classroom_active_grade_owner_v1(uuid,boolean) from public,anon,authenticated,service_role;


-- Preserve source-owned raw scores; faculty corrections live in the canonical grade row.
alter table public.buklod_education_grades
 add column faculty_override_score numeric,
 add column faculty_override_reason text,
 add column faculty_override_at timestamptz,
 add column faculty_override_by uuid references public.profiles(id),
 add constraint buklod_grade_override_shape_v1 check (
   (faculty_override_score is null and faculty_override_reason is null and faculty_override_at is null and faculty_override_by is null)
   or (faculty_override_score is not null and faculty_override_score between 0 and 100 and faculty_override_reason is not null
       and length(trim(faculty_override_reason)) between 5 and 500 and faculty_override_at is not null and faculty_override_by is not null)
 );

-- Only trusted owner-scoped RPC code can change correction fields; source sync changes raw score only.
create function private.buklod_classroom_override_write_guard_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if current_user in ('anon','authenticated','service_role') then
  if tg_op='INSERT' then
   if new.faculty_override_score is not null or new.faculty_override_reason is not null
    or new.faculty_override_at is not null or new.faculty_override_by is not null then
    raise exception 'Use the audited grade correction action';
   end if;
  elsif (new.faculty_override_score,new.faculty_override_reason,new.faculty_override_at,new.faculty_override_by)
     is distinct from (old.faculty_override_score,old.faculty_override_reason,old.faculty_override_at,old.faculty_override_by) then
   raise exception 'Use the audited grade correction action';
  end if;
 end if;
 return new;
end; $$;
revoke all on function private.buklod_classroom_override_write_guard_v1() from public,anon,authenticated,service_role;
create trigger classroom_override_write_guard before insert or update of faculty_override_score,faculty_override_reason,faculty_override_at,faculty_override_by
 on public.buklod_education_grades for each row execute function private.buklod_classroom_override_write_guard_v1();


-- Optional, already-equivalent RLE component. Existing classrooms default to academic-only.
alter table public.buklod_education_classrooms
 add column rle_weight_percent numeric(5,2) not null default 0
 check (rle_weight_percent>=0 and rle_weight_percent<100);

alter table public.buklod_education_grade_items add constraint buklod_classroom_rle_item_shape_v1 check (
 source_ref is distinct from 'classroom:rle:final:v1'
 or (source_system is not distinct from 'MANUAL' and category_id is null and assessment_id is null and points_possible=100)
);

create function private.buklod_classroom_rle_weight_guard_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   if new.rle_weight_percent<>0 then raise exception 'Configure RLE after classroom creation'; end if;
   return new;
 end if;
 if old.rle_weight_percent is not distinct from new.rle_weight_percent then return new; end if;
 if not private.buklod_classroom_active_grade_owner_v1(old.id)
   then raise exception 'Active classroom ownership required'; end if;
 if exists(select 1 from public.buklod_education_final_grades f where f.classroom_id=old.id and f.status in ('RELEASED','LOCKED'))
   then raise exception 'Reopen released or locked final grades before changing component weights'; end if;
 if new.rle_weight_percent>0 and new.grading_policy#>>'{component_rules,apply}'='FINAL' and new.grading_policy#>>'{component_rules,rle_mode}'<>'RAW'
   then raise exception 'Final-only conversion requires raw RLE'; end if;
 if new.rle_weight_percent>0 and not exists(select 1 from public.buklod_education_grade_items i
    where i.classroom_id=old.id and i.source_system='MANUAL' and i.source_ref='classroom:rle:final:v1')
   then raise exception 'Configure the canonical RLE grade item first'; end if;
 return new;
end; $$;
revoke all on function private.buklod_classroom_rle_weight_guard_v1() from public,anon,authenticated;
create trigger classroom_rle_weight_guard before insert or update of rle_weight_percent
 on public.buklod_education_classrooms for each row execute function private.buklod_classroom_rle_weight_guard_v1();

create function public.buklod_classroom_set_rle_weight_v1(p_classroom_id uuid,p_rle_weight numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); old_weight numeric; rle_item uuid;
begin
 if actor is null or p_rle_weight is null or not (p_rle_weight>=0 and p_rle_weight<100)
 or p_rle_weight<>round(p_rle_weight,2) then raise exception 'RLE weight must be from 0 to 99.99'; end if;
 select c.rle_weight_percent into old_weight from public.buklod_education_classrooms c
 where c.id=p_classroom_id and c.faculty_user_id=actor and c.status='ACTIVE' for update;
 if not found or not private.buklod_classroom_active_grade_owner_v1(p_classroom_id) then raise exception 'Active classroom ownership required'; end if;
 if old_weight<>p_rle_weight and exists(select 1 from public.buklod_education_final_grades f
    where f.classroom_id=p_classroom_id and f.status in ('RELEASED','LOCKED')) then
   raise exception 'Reopen released or locked final grades before changing component weights';
 end if;
 if p_rle_weight>0 then
   insert into public.buklod_education_grade_items(classroom_id,title,category,points_possible,created_by,item_type,source_system,source_ref,instructions,term_key)
   values(p_classroom_id,'RLE Final Grade','RLE',100,actor,'MANUAL','MANUAL','classroom:rle:final:v1',
          'Approved final RLE equivalent on the 0-100 scale. Never transmute twice.','FINALS')
   on conflict(classroom_id,source_system,source_ref) where source_system is not null and source_ref is not null do nothing;
   select id into rle_item from public.buklod_education_grade_items where classroom_id=p_classroom_id
     and source_system='MANUAL' and source_ref='classroom:rle:final:v1';
   if rle_item is null then raise exception 'RLE grade item could not be verified'; end if;
 end if;
 if old_weight<>p_rle_weight then
   update public.buklod_education_classrooms set rle_weight_percent=p_rle_weight,updated_at=now() where id=p_classroom_id;
 end if;
 return jsonb_build_object('academic_weight',100-p_rle_weight,'rle_weight',p_rle_weight,'grade_item_id',rle_item);
end; $$;
revoke all on function public.buklod_classroom_set_rle_weight_v1(uuid,numeric) from public,anon,authenticated;
grant execute on function public.buklod_classroom_set_rle_weight_v1(uuid,numeric) to authenticated;

-- Validate faculty-supplied 0–100 equivalence bands. No interpolation, guessing,
-- nearest match, alternate scale conversion, or automatic grading-policy change.
create function private.buklod_grade_equivalent_v1(raw numeric, rule jsonb)
returns numeric language plpgsql immutable set search_path='' as $$
declare band jsonb; lo numeric; eq numeric; previous numeric:=-1; last_eq numeric:=-1; result numeric;
begin
 if raw is null then return null; end if;
 if not (raw between 0 and 100) then raise exception 'Invalid grade percentage'; end if;
 if rule='"RAW"'::jsonb then return round(raw,4); end if;
 if rule='"TRANSMUTED_50_BASE"'::jsonb then return round(50+raw/2,4); end if;
 if rule is null or jsonb_typeof(rule)<>'array' or jsonb_array_length(rule) not between 1 and 101 then
  raise exception 'Select an approved conversion or enter the institutional scale';
 end if;
 for band in select value from jsonb_array_elements(rule) loop
  lo:=(band->>0)::numeric; eq:=(band->>1)::numeric;
  if jsonb_typeof(band)<>'array' or jsonb_array_length(band)<>2
    or jsonb_typeof(band->0)<>'number' or jsonb_typeof(band->1)<>'number'
    or lo is null or eq is null or (previous<0 and lo<>0) or lo<=previous
    or lo>100 or eq<last_eq or eq not between 0 and 100 or eq<>round(eq,4)
  then raise exception 'Use increasing minima starting at zero and nondecreasing 0–100 equivalents'; end if;
  if raw>=lo then result:=eq; end if;
  previous:=lo;last_eq:=eq;
 end loop;
 return result;
end; $$;
revoke all on function private.buklod_grade_equivalent_v1(numeric,jsonb) from public,anon,authenticated,service_role;

-- Raw RLE items are deliberately separate from the final equivalent item.
-- Store small, explicitly approved policies with the class and in final snapshots.
create function public.buklod_classroom_grading_rules_v1(p_classroom_id uuid,p_rules jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare c record; actor uuid:=auth.uid(); clinical boolean;
begin
 select * into c from public.buklod_education_classrooms
 where id=p_classroom_id and faculty_user_id=actor and status='ACTIVE' for update;
 if not found or not private.buklod_classroom_active_grade_owner_v1(p_classroom_id) then raise exception 'Active classroom ownership required'; end if;
 if exists(select from public.buklod_education_final_grades f where f.classroom_id=c.id and f.status in ('RELEASED','LOCKED'))
 then raise exception 'Reopen released or locked final grades before editing the conversion'; end if;
 if p_rules is null or jsonb_typeof(p_rules)<>'object' or octet_length(p_rules::text)>10000
   or coalesce(p_rules->>'apply','') not in ('COMPONENT','FINAL')
   or coalesce(p_rules->>'rle_mode','') not in ('EQUIVALENT','RAW')
   or (p_rules-'academic'-'rle'-'apply'-'rle_mode')<>'{}'::jsonb
 then raise exception 'Invalid grading rules'; end if;
 perform private.buklod_grade_equivalent_v1(0,p_rules->'academic');
 perform private.buklod_grade_equivalent_v1(0,p_rules->'rle');
 clinical:=p_rules->>'rle_mode'='RAW';
 if p_rules->>'apply'='FINAL' and (not clinical and c.rle_weight_percent>0 or p_rules->>'rle'<>'RAW')
 then raise exception 'Final-only conversion requires raw components'; end if;
 if exists(select from public.buklod_education_grade_items i join public.buklod_education_grades g on g.grade_item_id=i.id
   where i.classroom_id=c.id and ((clinical and i.source_ref='classroom:rle:final:v1')
    or (not clinical and i.source_ref like 'classroom:rle:raw:v1:%')))
 then raise exception 'RLE assessments and an RLE final equivalent cannot be combined'; end if;
 update public.buklod_education_classrooms set grading_policy=coalesce(grading_policy,'{}'::jsonb) ||
   jsonb_build_object('component_rules',p_rules),updated_at=now() where id=c.id;
 return true;
end; $$;
revoke all on function public.buklod_classroom_grading_rules_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.buklod_classroom_grading_rules_v1(uuid,jsonb) to authenticated;

create function public.buklod_classroom_add_rle_item_v1(p_classroom_id uuid,p_title text,p_term text,p_max numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid; item_ref text; actor uuid:=auth.uid();
begin
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor
   and c.status='ACTIVE' and c.rle_weight_percent>0 and c.grading_policy#>>'{component_rules,rle_mode}'='RAW' for update;
 if not found or not private.buklod_classroom_active_grade_owner_v1(p_classroom_id) then raise exception 'Active classroom with approved raw RLE required'; end if;
 if coalesce(p_term,'') not in ('PRELIM','MIDTERM','SEMIFINALS','FINALS') or length(trim(coalesce(p_title,''))) not between 1 and 100
   or p_max is null or not (p_max>0 and p_max<=100000) or p_max<>round(p_max,2)
 then raise exception 'Enter the RLE term, assessment title and maximum points'; end if;
 if exists(select from public.buklod_education_final_grades f where f.classroom_id=p_classroom_id and f.status in ('RELEASED','LOCKED'))
 then raise exception 'Reopen released or locked final grades before changing assessments'; end if;
 item_ref:='classroom:rle:raw:v1:'||p_term||':'||lower(regexp_replace(trim(p_title),'\s+',' ','g'));
 insert into public.buklod_education_grade_items(classroom_id,title,category,points_possible,created_by,item_type,source_system,source_ref,instructions,term_key)
 values(p_classroom_id,trim(p_title),'RLE',p_max,actor,'MANUAL','MANUAL',item_ref,'Raw clinical assessment',p_term)
 on conflict(classroom_id,source_system,source_ref) where source_system is not null and source_ref is not null do nothing;
 select id into target from public.buklod_education_grade_items where classroom_id=p_classroom_id and source_system='MANUAL'
   and source_ref=item_ref and points_possible=p_max and category_id is null;
 if target is null then raise exception 'Conflicting RLE assessment maximum'; end if;
 return target;
end; $$;
revoke all on function public.buklod_classroom_add_rle_item_v1(uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.buklod_classroom_add_rle_item_v1(uuid,text,text,numeric) to authenticated;

create function private.buklod_classroom_validate_component_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare ref text; clinical boolean; weight numeric;
begin
 select i.source_ref,coalesce(c.grading_policy#>>'{component_rules,rle_mode}','EQUIVALENT')='RAW', c.rle_weight_percent
 into ref,clinical,weight from public.buklod_education_grade_items i
 join public.buklod_education_classrooms c on c.id=i.classroom_id
 where i.id=new.grade_item_id and i.classroom_id=new.classroom_id;
 if ref like 'classroom:rle:%' then
  if weight<=0 or clinical<>(ref like 'classroom:rle:raw:v1:%') then
    raise exception 'RLE item incompatible with approved component rules';
  end if;
 end if;
 return new;
end; $$;
revoke all on function private.buklod_classroom_validate_component_v1() from public,anon,authenticated,service_role;
create trigger classroom_rle_component_shape before insert or update of score,grade_item_id,status on public.buklod_education_grades
 for each row execute function private.buklod_classroom_validate_component_v1();

create or replace function public.buklod_education_build_grade_breakdown_v1(
  p_classroom_id uuid,
  p_student_user_id uuid
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with class_config as (
    select c.id,c.grading_terms,c.rle_weight_percent,
      coalesce(c.grading_policy->'component_rules',jsonb_build_object('apply','COMPONENT',
        'academic',coalesce(c.grading_policy->>'formula','TRANSMUTED_50_BASE'),'rle_mode','EQUIVALENT')) as rules
    from public.buklod_education_classrooms c
    where c.id=p_classroom_id and auth.uid() is not null
      and ((public.buklod_education_is_faculty_owner_v2(c.id)
        and exists(select from public.profiles viewer where viewer.id=auth.uid() and viewer.is_active and viewer.user_deactivated_at is null)
        and public.buklod_education_faculty_has_permission_v2(c.id,'MANAGE_GRADEBOOK',auth.uid()))
        or (auth.uid()=p_student_user_id and exists(
          select 1 from public.buklod_education_enrollments e
          where e.classroom_id=c.id and e.student_user_id=auth.uid() and e.status='ACTIVE')))
  ), terms as (
    select
      upper(value->>'key') as term_key,
      coalesce(value->>'label', initcap(lower(value->>'key'))) as term_label,
      coalesce((value->>'weight_percent')::numeric,0) * (100-c.rle_weight_percent)/100 as term_weight_percent
    from class_config c,
         jsonb_array_elements(coalesce(c.grading_terms, public.buklod_education_default_grading_terms_v1())) value
    where c.id = p_classroom_id
  ),
  category_scores as (
    select
      gc.id as category_id,
      gc.term_key,
      gc.name as category_name,
      gc.weight_percent as category_weight_percent,
      t.term_label,
      t.term_weight_percent,
      round((t.term_weight_percent * gc.weight_percent) / 100.0, 6) as effective_weight_percent,
      coalesce(sum(coalesce(g.faculty_override_score,g.score)) filter (where g.status in ('RELEASED','LOCKED')),0)::numeric as earned,
      coalesce(sum(gi.points_possible) filter (where g.status in ('RELEASED','LOCKED')),0)::numeric as possible
    from public.buklod_education_grade_categories gc
    join terms t on t.term_key = gc.term_key
    left join public.buklod_education_grade_items gi
      on gi.category_id = gc.id
      and gi.classroom_id = p_classroom_id
    left join public.buklod_education_grades g
      on g.grade_item_id = gi.id and g.classroom_id = p_classroom_id
      and g.student_user_id = p_student_user_id
    where gc.classroom_id = p_classroom_id
    group by gc.id, gc.term_key, gc.name, gc.weight_percent,
             t.term_label, t.term_weight_percent
  ), scored as (
    select s.*, c.rules,
      case when s.possible>0 then private.buklod_grade_equivalent_v1(100*s.earned/s.possible,
        case when c.rules->>'apply'='FINAL' then '"RAW"'::jsonb else c.rules->'academic' end) end as equivalent_percent
    from category_scores s cross join class_config c
  )
  , academic as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'category_id', s.category_id,
    'conversion', case when s.rules->>'apply'='FINAL' then '"RAW"'::jsonb else s.rules->'academic' end,
    'final_conversion', case when s.rules->>'apply'='FINAL' then s.rules->'academic' end,
    'term_key', s.term_key,
    'term_label', s.term_label,
    'term_weight_percent', s.term_weight_percent,
    'category_name', s.category_name,
    'category_weight_percent', s.category_weight_percent,
    'weight_percent', s.effective_weight_percent,
    'earned', s.earned,
    'possible', s.possible,
    'raw_percent', case when s.possible > 0 then round((s.earned / s.possible) * 100,4) else null end,
    'category_percent', s.equivalent_percent,
    'equivalent_percent', s.equivalent_percent,
    'weighted_points', case when s.equivalent_percent is not null
      then round((s.equivalent_percent / 100.0) * s.effective_weight_percent,4) else 0 end,
    'represented', s.possible > 0
  ) order by case s.term_key when 'PRELIM' then 1 when 'MIDTERM' then 2 when 'SEMIFINALS' then 3 else 4 end,
             s.category_name), '[]'::jsonb)
  as breakdown from scored s
  ), rle as (
    select c.rle_weight_percent as weight,c.rules,
      case when c.rules->>'rle_mode'='RAW' then 'RLE' else max(i.id::text) end as item_id,
      sum(g.score) as earned, sum(i.points_possible) as possible,
      case when count(i.id)>0 and count(g.score)=count(i.id)
        then case when c.rules->>'rle_mode'='RAW'
          then private.buklod_grade_equivalent_v1(100*sum(g.score)/sum(i.points_possible),c.rules->'rle')
          else max(g.score) end end as score
    from class_config c
    left join public.buklod_education_grade_items i
      on i.classroom_id=c.id and i.source_system='MANUAL' and i.category_id is null
      and i.assessment_id is null and i.points_possible>0
      and case when c.rules->>'rle_mode'='RAW' then i.source_ref like 'classroom:rle:raw:v1:%'
        else i.source_ref='classroom:rle:final:v1' and i.points_possible=100 end
    left join public.buklod_education_grades g on g.classroom_id=c.id
      and g.grade_item_id=i.id and g.student_user_id=p_student_user_id
      and g.status in ('RELEASED','LOCKED') and g.score between 0 and i.points_possible
    where c.rle_weight_percent>0
    group by c.rle_weight_percent,c.rules
  )
  select academic.breakdown || coalesce((
    select jsonb_agg(jsonb_build_object(
      'category_id',coalesce(rle.item_id,'RLE'),'term_key','RLE',
      'term_label','RLE','category_name','RLE Final Grade',
      'term_weight_percent',rle.weight,'category_weight_percent',100,
      'weight_percent',rle.weight,'earned',rle.earned,
      'possible',rle.possible,'raw_percent',case when rle.score is not null then round(100*rle.earned/rle.possible,4) end,
      'category_percent',rle.score,'equivalent_percent',rle.score,
      'weighted_points',case when rle.score is null then 0 else round(rle.score*rle.weight/100,4) end,
      'represented',rle.score is not null,'component','RLE',
      'conversion',case when rle.rules->>'rle_mode'='RAW' then rle.rules->'rle' else '"ALREADY_EQUIVALENT"'::jsonb end))
    from rle
  ),'[]'::jsonb) from academic;
$$;

-- Same rounding at both computation and release. Raw components are converted
-- together only when faculty explicitly selected final-only transmutation.
create function private.buklod_classroom_final_value_v1(p_classroom_id uuid,weighted numeric)
returns numeric language sql stable security invoker set search_path='' as $$
 select case when c.grading_policy#>>'{component_rules,apply}'='FINAL'
  then private.buklod_grade_equivalent_v1(least(100,round(weighted,4)),c.grading_policy#>'{component_rules,academic}')
  else round(weighted,4) end
 from public.buklod_education_classrooms c where c.id=p_classroom_id;
$$;
revoke all on function private.buklod_classroom_final_value_v1(uuid,numeric) from public,anon,authenticated,service_role;

create or replace function public.buklod_education_faculty_final_grade_summary_v1(p_classroom_id uuid)
returns table(
  student_user_id uuid,
  display_name text,
  weighted_points numeric,
  covered_weight numeric,
  current_percent numeric,
  positive_categories integer,
  represented_categories integer,
  ready_for_final boolean,
  final_grade numeric,
  final_status text
)
language sql
stable
security definer
set search_path = ''
as $$
  with authorized as (
    select c.id, c.grading_terms,c.rle_weight_percent
    from public.buklod_education_classrooms c
    where c.id = p_classroom_id
      and public.buklod_education_is_faculty_owner_v2(c.id)
      and exists(select from public.profiles viewer where viewer.id=auth.uid() and viewer.is_active and viewer.user_deactivated_at is null)
      and public.buklod_education_faculty_has_permission_v2(c.id,'MANAGE_GRADEBOOK',auth.uid())
  ), terms as (
    select upper(value->>'key') as term_key,
           coalesce((value->>'weight_percent')::numeric,0) as term_weight
    from authorized a,
         jsonb_array_elements(coalesce(a.grading_terms, public.buklod_education_default_grading_terms_v1())) value
  ), config as (
    select
      coalesce((select sum(term_weight) from terms),0)::numeric as term_total,
      count(*) filter (where x.category_total is distinct from 100::numeric)::integer as invalid_terms,
      (coalesce(sum(x.positive_categories),0)::integer + coalesce((select case when rle_weight_percent>0 then 1 else 0 end from authorized),0)) as positive_categories
    from (
      select t.term_key, coalesce(sum(gc.weight_percent),0)::numeric as category_total,
             count(gc.id) filter (where gc.weight_percent > 0)::integer as positive_categories
      from terms t
      left join public.buklod_education_grade_categories gc
        on gc.classroom_id = p_classroom_id and gc.term_key = t.term_key
      group by t.term_key
    ) x
  ), roster as (
    select e.student_user_id
    from public.buklod_education_enrollments e
    join authorized a on a.id = e.classroom_id
    where e.status = 'ACTIVE' and e.student_user_id is not null
  ), expanded as (
    select r.student_user_id, b.item
    from roster r
    cross join lateral jsonb_array_elements(
      public.buklod_education_build_grade_breakdown_v1(p_classroom_id, r.student_user_id)
    ) b(item)
  ), scores as (
    select
      e.student_user_id,
      coalesce(sum((e.item->>'weighted_points')::numeric),0)::numeric as weighted_points,
      coalesce(sum(case when (e.item->>'represented')::boolean and (e.item->>'weight_percent')::numeric > 0
        then (e.item->>'weight_percent')::numeric else 0 end),0)::numeric as covered_weight,
      count(*) filter (where (e.item->>'weight_percent')::numeric > 0 and (e.item->>'represented')::boolean)::integer as represented_categories
    from expanded e
    group by e.student_user_id
  )
  select
    r.student_user_id,
    coalesce(nullif(to_jsonb(p)->>'display_name',''), nullif(to_jsonb(p)->>'full_name',''),
             nullif(to_jsonb(p)->>'name',''), nullif(to_jsonb(p)->>'username',''), 'Student')::text,
    round(coalesce(s.weighted_points,0),4),
    round(coalesce(s.covered_weight,0),4),
    case when coalesce(s.covered_weight,0) > 0
      then round((s.weighted_points / s.covered_weight) * 100,4) else null end,
    cfg.positive_categories,
    coalesce(s.represented_categories,0),
    (abs(cfg.term_total - 100) < 0.0001 and cfg.invalid_terms = 0
      and cfg.positive_categories > 0
      and coalesce(s.represented_categories,0) = cfg.positive_categories),
    fg.computed_grade,
    fg.status
  from roster r
  cross join config cfg
  left join scores s on s.student_user_id = r.student_user_id
  left join public.profiles p on p.id = r.student_user_id
  left join public.buklod_education_final_grades fg
    on fg.classroom_id = p_classroom_id and fg.student_user_id = r.student_user_id
  order by 2;
$$;

create or replace function public.buklod_education_compute_final_grade_v1(
  p_classroom_id uuid,
  p_student_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_term_total numeric;
  v_invalid_terms integer;
  v_positive integer;
  v_represented integer;
  v_total_weight numeric;
  v_weighted_points numeric;
  v_breakdown jsonb;
  v_existing public.buklod_education_final_grades%rowtype;
  v_result public.buklod_education_final_grades%rowtype;
begin
  if auth.uid() is null or not coalesce(public.buklod_education_is_faculty_owner_v2(p_classroom_id),false) then
    raise exception 'Classroom not found or not authorized.';
  end if;
  perform 1 from public.buklod_education_classrooms c
    where c.id=p_classroom_id and c.status='ACTIVE' and c.faculty_user_id=auth.uid() for update;
  if not found or not private.buklod_classroom_active_grade_owner_v1(p_classroom_id) then raise exception 'Active classroom required.'; end if;
  if not exists (
    select 1 from public.buklod_education_enrollments e
    where e.classroom_id = p_classroom_id and e.student_user_id = p_student_user_id and e.status = 'ACTIVE'
  ) then
    raise exception 'Student is not actively enrolled.';
  end if;

  with terms as (
    select upper(value->>'key') term_key, coalesce((value->>'weight_percent')::numeric,0) term_weight
    from public.buklod_education_classrooms c,
         jsonb_array_elements(coalesce(c.grading_terms, public.buklod_education_default_grading_terms_v1())) value
    where c.id = p_classroom_id
  ), term_categories as (
    select t.term_key, coalesce(sum(gc.weight_percent),0)::numeric category_total
    from terms t left join public.buklod_education_grade_categories gc
      on gc.classroom_id = p_classroom_id and gc.term_key = t.term_key
    group by t.term_key
  )
  select coalesce((select sum(term_weight) from terms),0),
         count(*) filter (where category_total is distinct from 100::numeric)
  into v_term_total, v_invalid_terms
  from term_categories;

  if abs(v_term_total - 100) >= 0.0001 or v_invalid_terms <> 0 then
    raise exception 'Final grade requires term weights totaling 100%% and category weights totaling 100%% inside every term.';
  end if;

  v_breakdown := public.buklod_education_build_grade_breakdown_v1(p_classroom_id, p_student_user_id);

  with x as (select value item from jsonb_array_elements(v_breakdown))
  select
    count(*) filter (where (item->>'weight_percent')::numeric > 0),
    count(*) filter (where (item->>'weight_percent')::numeric > 0 and (item->>'represented')::boolean),
    coalesce(sum((item->>'weight_percent')::numeric),0),
    coalesce(sum((item->>'weighted_points')::numeric),0)
  into v_positive, v_represented, v_total_weight, v_weighted_points
  from x;

  if v_positive <= 0 or v_represented <> v_positive or abs(v_total_weight - 100) >= 0.0001 then
    raise exception 'Every positive-weight category in every grading term must have released or locked graded work before finalization.';
  end if;

  select * into v_existing
  from public.buklod_education_final_grades
  where classroom_id = p_classroom_id and student_user_id = p_student_user_id;

  if v_existing.id is not null and v_existing.status in ('RELEASED','LOCKED') then
    raise exception 'Released/locked final grade must be reopened before recomputation.';
  end if;

  insert into public.buklod_education_final_grades(
    classroom_id, student_user_id, computed_grade, covered_weight, breakdown,
    status, calculated_at, released_at, locked_at, updated_by, updated_at
  ) values (
    p_classroom_id, p_student_user_id, private.buklod_classroom_final_value_v1(p_classroom_id,v_weighted_points), 100, v_breakdown,
    'DRAFT', now(), null, null, auth.uid(), now()
  )
  on conflict (classroom_id, student_user_id) do update set
    computed_grade = excluded.computed_grade,
    covered_weight = excluded.covered_weight,
    breakdown = excluded.breakdown,
    status = 'DRAFT', calculated_at = now(), released_at = null, locked_at = null,
    updated_by = auth.uid(), updated_at = now()
  returning * into v_result;

  insert into public.buklod_education_final_grade_audit(
    final_grade_id, changed_by, old_grade, new_grade, old_status, new_status, reason
  ) values (
    v_result.id, auth.uid(), v_existing.computed_grade, v_result.computed_grade,
    v_existing.status, 'DRAFT', 'Term-aware final grade computed from released/locked grade items'
  );

  return v_result.id;
end;
$$;

-- Refuse stale draft final release when RLE is required or was in the saved breakdown.
create function private.buklod_classroom_rle_release_guard_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare rle_weight numeric; current_breakdown jsonb; current_total numeric;
begin
 if new.status not in ('RELEASED','LOCKED') or (tg_op='UPDATE' and old.status in ('RELEASED','LOCKED')) then return new; end if;
 select c.rle_weight_percent into rle_weight from public.buklod_education_classrooms c
 where c.id=new.classroom_id for update;
 if not found or not private.buklod_classroom_active_grade_owner_v1(new.classroom_id,true) then raise exception 'Active classroom ownership required'; end if;
 if not exists(select from public.buklod_education_enrollments e where e.classroom_id=new.classroom_id and e.student_user_id=new.student_user_id and e.status='ACTIVE') then raise exception 'Active student required'; end if;
 current_breakdown:=public.buklod_education_build_grade_breakdown_v1(new.classroom_id,new.student_user_id);
 if current_breakdown is distinct from new.breakdown
 or not exists(select 1 from jsonb_array_elements(current_breakdown))
 or exists(select 1 from jsonb_array_elements(current_breakdown) v where (v->>'weight_percent')::numeric>0 and not (v->>'represented')::boolean)
 then raise exception 'Recompute the final grade after all required components are released'; end if;
 select coalesce(sum((v->>'weighted_points')::numeric),0) into current_total from jsonb_array_elements(current_breakdown) v;
 if private.buklod_classroom_final_value_v1(new.classroom_id,current_total) is distinct from new.computed_grade then raise exception 'Final grade does not match released components'; end if;
 return new;
end; $$;
revoke all on function private.buklod_classroom_rle_release_guard_v1() from public,anon,authenticated;
create trigger classroom_rle_release_guard before insert or update of status on public.buklod_education_final_grades
 for each row execute function private.buklod_classroom_rle_release_guard_v1();

-- Student-visible RLE breakdown follows the released canonical snapshot.
CREATE OR REPLACE FUNCTION public.buklod_education_my_gradebook_v1(p_classroom_id uuid)
 RETURNS TABLE(classroom_id uuid, class_name text, category_total numeric, weighted_points numeric, covered_weight numeric, current_percent numeric, breakdown jsonb, final_grade numeric, final_status text, final_released_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_breakdown jsonb;
begin
  if v_uid is null or not exists (
    select 1
    from public.buklod_education_enrollments e
    where e.classroom_id = p_classroom_id
      and e.student_user_id = v_uid
      and e.status = 'ACTIVE'
  ) then
    raise exception 'You are not actively enrolled in this classroom.';
  end if;

  -- Keep released RLE breakdown and final grade on the same authoritative snapshot.
  select fg.breakdown into v_breakdown
  from public.buklod_education_final_grades fg
  where fg.classroom_id=p_classroom_id and fg.student_user_id=v_uid
    and fg.status in ('RELEASED','LOCKED')
    and jsonb_typeof(fg.breakdown)='array' and jsonb_array_length(fg.breakdown)>0;
  if not found then
    v_breakdown := public.buklod_education_build_grade_breakdown_v1(p_classroom_id,v_uid);
  end if;

  return query
  with expanded as (
    select value as item
    from jsonb_array_elements(v_breakdown)
  ),
  totals as (
    select
      coalesce(sum((item->>'weight_percent')::numeric),0)::numeric as category_total,
      coalesce(sum((item->>'weighted_points')::numeric),0)::numeric as weighted_points,
      coalesce(sum(
        case when (item->>'represented')::boolean
          and (item->>'weight_percent')::numeric > 0
          then (item->>'weight_percent')::numeric
          else 0
        end
      ),0)::numeric as covered_weight
    from expanded
  )
  select
    c.id,
    c.name,
    round(t.category_total,4),
    round(t.weighted_points,4),
    round(t.covered_weight,4),
    case when t.covered_weight > 0
      then round((t.weighted_points / t.covered_weight) * 100,4)
      else null
    end,
    v_breakdown,
    case when fg.status in ('RELEASED','LOCKED') then fg.computed_grade else null end,
    case when fg.status in ('RELEASED','LOCKED') then fg.status else null end,
    case when fg.status in ('RELEASED','LOCKED') then fg.released_at else null end
  from public.buklod_education_classrooms c
  cross join totals t
  left join public.buklod_education_final_grades fg
    on fg.classroom_id = c.id
    and fg.student_user_id = v_uid
  where c.id = p_classroom_id;
end;
$function$;


-- One request replaces the screen's classroom select. A stale owner ID must
-- not make the import, edit or release controls available after revocation.
create function public.buklod_classroom_grade_context_v1(p_classroom_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
   'id',c.id,'status',c.status,'faculty_user_id',c.faculty_user_id,
   'grading_terms',c.grading_terms,'passing_percent',c.passing_percent,
   'rle_weight_percent',c.rle_weight_percent,'grading_policy',c.grading_policy,
   'can_edit',private.buklod_classroom_active_grade_owner_v1(c.id),
   'can_release',private.buklod_classroom_active_grade_owner_v1(c.id,true))
 from public.buklod_education_classrooms c
 where c.id=p_classroom_id and auth.uid() is not null
   and public.buklod_education_is_faculty_owner_v2(c.id)
   and exists(select from public.profiles viewer where viewer.id=auth.uid() and viewer.is_active and viewer.user_deactivated_at is null)
   and public.buklod_education_faculty_has_permission_v2(c.id,'MANAGE_GRADEBOOK',auth.uid())
$$;
revoke all on function public.buklod_classroom_grade_context_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_grade_context_v1(uuid) to authenticated;

-- Use the roster and structured profile fields for export. Never guess a surname.
create function public.buklod_classroom_export_names_v1(p_classroom_id uuid)
returns table(roster_id uuid,student_user_id uuid,official_name text,surname text,first_name text,middle_name text,suffix text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_classroom_active_grade_owner_v1(p_classroom_id)
 then raise exception 'Classroom ownership required'; end if;
 return query select r.id,r.student_user_id,r.official_name,p.surname,p.first_name,p.middle_name,p.suffix
 from public.buklod_education_roster_members r
 left join public.profiles p on p.id=r.student_user_id and r.link_status='LINKED'
 where r.classroom_id=p_classroom_id order by r.id;
end; $$;
revoke all on function public.buklod_classroom_export_names_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_export_names_v1(uuid) to authenticated;

-- Item-level faculty viewer. Only the selected active student is loaded.
create function public.buklod_classroom_faculty_grade_fields_v1(p_classroom_id uuid,p_student_id uuid)
returns table(item_id uuid,title text,term_key text,category_id uuid,points_possible numeric,source_ref text,
 score numeric,status text,updated_at timestamptz,editable boolean,source_system text,original_score numeric,override_score numeric,override_reason text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.buklod_classroom_active_grade_owner_v1(p_classroom_id)
 then raise exception 'Active classroom ownership required'; end if;
 if not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id
   and e.student_user_id=p_student_id and e.status='ACTIVE') then raise exception 'Active student required'; end if;
 return query select i.id,i.title,i.term_key,i.category_id,i.points_possible,i.source_ref,coalesce(g.faculty_override_score,g.score),g.status,g.updated_at,
   ((coalesce(upper(i.source_system),'MANUAL')='MANUAL' and i.assessment_id is null and coalesce(g.status,'DRAFT')<>'LOCKED')
      or (upper(i.source_system) in ('BUKLOD_QUIZ','BUKLOD_ATTENDANCE') and g.status='RELEASED' and g.score is not null and i.points_possible=100)),
   coalesce(i.source_system,'MANUAL'),g.score,g.faculty_override_score,g.faculty_override_reason
 from public.buklod_education_grade_items i left join public.buklod_education_grades g
  on g.grade_item_id=i.id and g.classroom_id=p_classroom_id and g.student_user_id=p_student_id
 where i.classroom_id=p_classroom_id and (coalesce(i.source_ref,'') not like 'classroom:rle:%' or exists (
    select from public.buklod_education_classrooms c where c.id=p_classroom_id and c.rle_weight_percent>0
     and (coalesce(c.grading_policy#>>'{component_rules,rle_mode}','EQUIVALENT')='RAW')=(i.source_ref like 'classroom:rle:raw:v1:%')))
 order by i.term_key,i.title,i.id;
end; $$;
revoke all on function public.buklod_classroom_faculty_grade_fields_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_faculty_grade_fields_v1(uuid,uuid) to authenticated;

-- Atomic approved correction + canonical final recomputation. Preserve source records and locked finals.
create function public.buklod_classroom_save_grade_field_v1(
 p_classroom_id uuid,p_student_id uuid,p_item_id uuid,p_score numeric,p_expected_updated_at timestamptz,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item record; old_grade record; existing boolean; grade_id uuid; final_row record;
 breakdown jsonb; covered numeric; total_weight numeric; positive integer; represented integer; result_id uuid; source_owned boolean;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 perform 1 from public.buklod_education_classrooms c where c.id=p_classroom_id and c.faculty_user_id=actor
 and c.status='ACTIVE' for update;
 if not found or not private.buklod_classroom_active_grade_owner_v1(p_classroom_id,true) then raise exception 'Active classroom ownership required'; end if;
 if p_score is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 then
  raise exception 'A valid score and correction reason are required'; end if;
 if not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id
  and e.student_user_id=p_student_id and e.status='ACTIVE') then raise exception 'Active student required'; end if;
 select i.id,i.points_possible,i.source_system,i.assessment_id into item
 from public.buklod_education_grade_items i where i.id=p_item_id and i.classroom_id=p_classroom_id for update;
 if not found or item.points_possible<=0 or not (p_score>=0 and p_score<=item.points_possible)
 then raise exception 'Grade item or score outside allowed range'; end if;
 source_owned:=coalesce(upper(item.source_system),'MANUAL')<>'MANUAL' or item.assessment_id is not null;
 if source_owned and (coalesce(upper(item.source_system),'') not in ('BUKLOD_QUIZ','BUKLOD_ATTENDANCE') or item.points_possible<>100) then
  raise exception 'Source-managed record: correct the original assessment source'; end if;
 select f.id,f.status into final_row from public.buklod_education_final_grades f
 where f.classroom_id=p_classroom_id and f.student_user_id=p_student_id for update;
 if final_row.status in ('RELEASED','LOCKED') then raise exception 'Reopen the final grade before correcting scores'; end if;
 select g.id,g.score,g.status,g.updated_at,g.faculty_override_score into old_grade from public.buklod_education_grades g
 where g.classroom_id=p_classroom_id and g.grade_item_id=p_item_id and g.student_user_id=p_student_id for update;
 existing:=found;
 if existing and old_grade.status='LOCKED' then raise exception 'Unlock the item grade before correcting it'; end if;
 if (existing and old_grade.updated_at is distinct from p_expected_updated_at)
 or (not existing and p_expected_updated_at is not null) then raise exception 'Score changed; refresh before editing'; end if;
 if source_owned then
  if not existing or old_grade.status<>'RELEASED' or old_grade.score is null then
   raise exception 'A released source score is required for a Classroom adjustment'; end if;
  grade_id:=old_grade.id;
  update public.buklod_education_grades set
    faculty_override_score=case when p_score=old_grade.score then null else p_score end,
    faculty_override_reason=case when p_score=old_grade.score then null else trim(p_reason) end,
    faculty_override_at=case when p_score=old_grade.score then null else now() end,
    faculty_override_by=case when p_score=old_grade.score then null else actor end,
    updated_at=now(),updated_by=actor where id=grade_id;
 elsif existing then
  grade_id:=old_grade.id;
  update public.buklod_education_grades set score=p_score,status='RELEASED',updated_at=now(),updated_by=actor where id=grade_id;
 else
  insert into public.buklod_education_grades(classroom_id,grade_item_id,student_user_id,score,status,updated_at,updated_by)
  values(p_classroom_id,p_item_id,p_student_id,p_score,'RELEASED',now(),actor) returning id into grade_id;
 end if;
 insert into public.buklod_education_grade_audit(grade_id,changed_by,old_score,new_score,old_status,new_status,reason)
 values(grade_id,actor,coalesce(old_grade.faculty_override_score,old_grade.score),p_score,old_grade.status,'RELEASED',case when source_owned then 'Classroom adjustment (original source retained): '||trim(p_reason) else trim(p_reason) end);
 breakdown:=public.buklod_education_build_grade_breakdown_v1(p_classroom_id,p_student_id);
 select coalesce(sum((b->>'weight_percent')::numeric),0),
 coalesce(sum((b->>'weight_percent')::numeric) filter(where (b->>'represented')::boolean),0),
 count(*) filter(where (b->>'weight_percent')::numeric>0),
 count(*) filter(where (b->>'weight_percent')::numeric>0 and (b->>'represented')::boolean)
 into total_weight,covered,positive,represented from jsonb_array_elements(breakdown) b;
 if positive>0 and positive=represented and abs(total_weight-100)<0.0001 and abs(covered-100)<0.0001 then
  result_id:=public.buklod_education_compute_final_grade_v1(p_classroom_id,p_student_id);
 elsif final_row.id is not null then
  raise exception 'Existing final draft cannot be recomputed with incomplete grading setup';
 end if;
 return jsonb_build_object('grade_id',grade_id,'final_grade_id',result_id,'covered_weight',covered,'final_ready',result_id is not null);
end; $$;
revoke all on function public.buklod_classroom_save_grade_field_v1(uuid,uuid,uuid,numeric,timestamptz,text) from public,anon,authenticated;
grant execute on function public.buklod_classroom_save_grade_field_v1(uuid,uuid,uuid,numeric,timestamptz,text) to authenticated;

-- Individual student item-level viewer; drafts, peer grades and source-internal data are never returned.
create function public.buklod_classroom_my_released_items_v1(p_classroom_id uuid)
returns table(item_id uuid,title text,term_key text,category text,score numeric,points_possible numeric,occurred_at timestamptz,status text,source_system text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.buklod_education_enrollments e where e.classroom_id=p_classroom_id and e.student_user_id=auth.uid() and e.status='ACTIVE') then raise exception 'Active classroom enrollment required'; end if;
 return query select i.id,i.title,i.term_key,i.category,coalesce(g.faculty_override_score,g.score),i.points_possible,(to_jsonb(i)->>'occurred_at')::timestamptz,g.status,coalesce(i.source_system,'MANUAL')
 from public.buklod_education_grades g join public.buklod_education_grade_items i on i.id=g.grade_item_id and i.classroom_id=g.classroom_id
 where g.classroom_id=p_classroom_id and g.student_user_id=auth.uid() and g.status in ('RELEASED','LOCKED') order by (to_jsonb(i)->>'occurred_at')::timestamptz desc nulls last,i.title,i.id;
end $$;

revoke all on function public.buklod_classroom_my_released_items_v1(uuid) from public,anon,authenticated;
grant execute on function public.buklod_classroom_my_released_items_v1(uuid) to authenticated;

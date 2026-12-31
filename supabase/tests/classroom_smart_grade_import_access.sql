begin;
set local statement_timeout='15s';
do $$
declare sig text;
begin
 foreach sig in array array[
  'public.buklod_classroom_grade_import_roster_v1(uuid)',
  'public.buklod_classroom_import_grade_rows_v1(uuid,jsonb,text,boolean,boolean)',
  'public.buklod_classroom_set_rle_weight_v1(uuid,numeric)',
  'public.buklod_classroom_export_names_v1(uuid)',
  'public.buklod_classroom_faculty_grade_fields_v1(uuid,uuid)',
  'public.buklod_classroom_save_grade_field_v1(uuid,uuid,uuid,numeric,timestamptz,text)',
  'public.buklod_classroom_create_dated_v1(text,text,text,text,text,date,date,date[],uuid)',
  'public.buklod_classroom_recitation_open_v1(uuid,text,numeric,uuid)',
  'public.buklod_classroom_recitation_state_v1(uuid)',
  'public.buklod_classroom_recitation_join_v1(uuid,uuid)',
  'public.buklod_classroom_recitation_grade_v1(uuid,uuid,uuid,numeric)',
  'public.buklod_classroom_recitation_close_v1(uuid,uuid)',
  'public.buklod_classroom_my_released_items_v1(uuid)',
  'public.buklod_classroom_extend_submission_v1(uuid,uuid,timestamptz,numeric,text)',
  'public.buklod_classroom_grade_submission_extended_v1(uuid,numeric,text,boolean)',
  'public.buklod_classroom_quickcheck_catalog_v1(uuid)',
  'public.buklod_classroom_quickcheck_reconcile_v1(uuid,uuid,text,uuid,date,boolean)'
 ] loop
  if has_function_privilege('anon',sig,'EXECUTE') or not has_function_privilege('authenticated',sig,'EXECUTE') then
   raise exception 'Incorrect grade-import RPC privilege: %',sig;
  end if;
 end loop;
 foreach sig in array array[
  'private.buklod_classroom_rle_weight_guard_v1()',
  'private.buklod_classroom_rle_release_guard_v1()',
  'private.buklod_classroom_override_write_guard_v1()',
  'private.buklod_classroom_term_at_v1(uuid,timestamptz)',
  'private.buklod_classroom_submission_deadline_guard_v1()'
 ] loop
  if has_function_privilege('anon',sig,'EXECUTE') or has_function_privilege('authenticated',sig,'EXECUTE') then
   raise exception 'Private RLE guard exposed: %',sig;
  end if;
 end loop;
 if not exists(select 1 from pg_trigger where tgrelid='public.buklod_education_classrooms'::regclass and tgname='classroom_rle_weight_guard' and tgenabled<>'D')
 or not exists(select 1 from pg_trigger where tgrelid='public.buklod_education_final_grades'::regclass and tgname='classroom_rle_release_guard' and tgenabled<>'D') then
  raise exception 'RLE protection triggers missing';
 end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$
declare room uuid:='00000000-0000-4000-8000-000000000098';
begin
 begin
  perform public.buklod_classroom_grade_import_roster_v1(room);
  raise exception 'Unauthorized roster preview unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm<>'Active classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_import_grade_rows_v1(room,'[]'::jsonb,'test.xlsx',false,false);
  raise exception 'Unauthorized import unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm<>'Active classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_set_rle_weight_v1(room,40);
  raise exception 'Unauthorized RLE settings unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm<>'Active classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_export_names_v1(room);
  raise exception 'Foreign names unexpectedly visible';
 exception when raise_exception then
  if sqlerrm<>'Classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_faculty_grade_fields_v1(room,'00000000-0000-4000-8000-000000000097');
  raise exception 'Foreign grade editor unexpectedly visible';
 exception when raise_exception then
  if sqlerrm<>'Active classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_save_grade_field_v1(room,'00000000-0000-4000-8000-000000000097','00000000-0000-4000-8000-000000000096',90,null,'Fixture correction');
  raise exception 'Foreign grade edit unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm<>'Active classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_recitation_state_v1(room);
  raise exception 'Foreign recitation exposed';
 exception when raise_exception then
  if sqlerrm<>'Active classroom access required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_quickcheck_catalog_v1(room);
  raise exception 'Foreign Quick Check source exposed';
 exception when raise_exception then
  if sqlerrm<>'Active classroom ownership required' then raise; end if;
 end;
 begin
  perform public.buklod_classroom_my_released_items_v1(room);
  raise exception 'Foreign student grades exposed';
 exception when raise_exception then
  if sqlerrm<>'Active classroom enrollment required' then raise; end if;
 end;
 if public.buklod_education_build_grade_breakdown_v1(room,'00000000-0000-4000-8000-000000000097') is distinct from '[]'::jsonb then
  raise exception 'Foreign grade breakdown exposed';
 end if;
end $$;
rollback;

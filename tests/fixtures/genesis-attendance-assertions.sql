-- Run only on the disposable fixture after the exact migrations.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000090',true);
do $$
declare
 s uuid:='00000000-0000-4000-8000-000000000010';
 e uuid:='00000000-0000-4000-8000-000000000020';
 d date:=(now() at time zone 'Asia/Manila')::date;
 n bigint; j jsonb;
begin
 select count(*) into n from public.get_buklod_attendance_event_report(e);
 if n<>3 then raise exception 'Event report expected 3, got %',n; end if;
 select count(*) into n from public.get_buklod_attendance_event_report(e) where method='home_checkin' and status='late';
 if n<>1 then raise exception 'Expected one approved late home record'; end if;
 select count(*) into n from public.get_buklod_attendance_event_report(e) where method='qr' and status='present';
 if n<>1 then raise exception 'Official QR must win over duplicate home record'; end if;
 j:=public.buklod_cluster_attendance_snapshot_v1(s);
 if (j->>'checked_in')::int<>3 or (j->>'members')::int<>4 or (j->>'pending')::int<>1 then raise exception 'Incorrect snapshot: %',j; end if;
 select count(*) into n from public.get_buklod_attendance_scope_log(s,d,d,null::uuid,null::text,null::text,null::boolean,200,0);
 if n<>4 then raise exception 'Legacy 9-argument report expected 4, got %',n; end if;
 select count(*) into n from public.get_buklod_attendance_scope_log(s,d,d,e,null::uuid,null::text,null::text,null::boolean,200,0);
 if n<>3 then raise exception '10-argument event report expected 3, got %',n; end if;
 select count(*) into n from public.get_buklod_attendance_scope_log(s,d,d,e,'  FIXTURE EVENT  '::text,null::uuid,null::text,null::text,null::boolean,200,0);
 if n<>3 then raise exception '11-argument event title report expected 3, got %',n; end if;
 select count(*) into n from public.get_buklod_attendance_scope_log(s,d,d,null::uuid,null::text,null::uuid,null::text,'home_checkin'::text,true,200,0);
 if n<>1 then raise exception 'Verified home filter failed'; end if;
 select max(total_count) into n from public.get_buklod_attendance_scope_log(s,d,d,null::uuid,null::text,null::uuid,null::text,null::text,null::boolean,1,1);
 if n<>4 then raise exception 'Pagination total count failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$
declare s uuid:='00000000-0000-4000-8000-000000000010'; d date:=(now() at time zone 'Asia/Manila')::date; denied boolean:=false;
begin
 begin
 perform public.get_buklod_attendance_scope_log(s,d,d,null::uuid,null::text,null::uuid,null::text,null::text,null::boolean,200,0);
 exception when raise_exception then
 if sqlerrm='Attendance report access required' then denied:=true; else raise; end if;
 end;
 if not denied then raise exception 'Unauthorized actor could query report'; end if;
end $$;
rollback;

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
rollback;

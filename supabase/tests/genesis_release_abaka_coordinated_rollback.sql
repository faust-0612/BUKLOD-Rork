-- Run inside the isolated switchboard fixture after an enabled release rolls back.
do $$
begin
  if (select count(*) from private.buklod_abaka_auto_runs) <> 1
     or not exists (select 1 from private.buklod_abaka_auto_runs where status='running' and attempts=1)
     or exists (select 1 from public.buklod_abc_doctrinal_lessons)
     or exists (select 1 from private.buklod_abc_doctrine_publication_audit) then
    raise exception 'Late ABAKA work changed the pending lease, lesson or publication state';
  end if;
end $$;

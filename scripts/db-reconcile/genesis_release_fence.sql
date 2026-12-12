-- Stop Genesis writes independently of Expo. Leave snapshots, audit, ledgers and reads intact.
do $fence$
declare f text; j record; r regprocedure;
begin
 foreach f in array array[/*FLAGS*/] loop
  execute format('update private.%I set enabled=false where singleton',f);
 end loop;
 for j in select jobid from cron.job join (values /*JOBS*/) p(n,s,c,w) on jobname=p.n where active loop
   perform cron.alter_job(j.jobid,active:=false);
 end loop;
 revoke select,insert on public.buklod_open_discipleship_resources from authenticated;
 revoke select on public.buklod_church_org_identity_verifications from authenticated;
 revoke execute on function private.buklod_church_org_exact_admin_v1(uuid),private.buklod_open_discipleship_allowed_v1(uuid,boolean),public.buklod_open_discipleship_permissions_v1(uuid) from authenticated;
 revoke execute on function public.buklod_submit_church_org_identity_v1(uuid,text),
   public.buklod_review_church_org_identity_v1(uuid,text,text) from authenticated;
 for r in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
  and left(proname,9)='saliksik_' and provolatile='v' loop
   execute format('revoke execute on function %s from authenticated,service_role',r);
 end loop;
 update public.buklod_point_rules set is_active=false where activity_type in
 ('saliksik_discover','saliksik_investigate','saliksik_master','saliksik_series') and is_active;
 update public.saliksik_rollout set member_enabled=false where id and member_enabled;
end $fence$;

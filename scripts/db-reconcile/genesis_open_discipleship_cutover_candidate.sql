-- Run only inside the reviewed coordinated transaction, after its switchboard.
-- No new tables, identity mutations, resource writes or ledger changes.
DO $cutover$
DECLARE
 phase text := current_setting('buklod.open_discipleship_phase',true);
 receipt jsonb := current_setting('buklod.open_discipleship_receipt',true)::jsonb;
 expected_phase text;
 actual_phase text;
 stored_evidence jsonb;
 rel regclass;
 fn regprocedure;
 r text;
 p text;
 desired boolean;
 on_count integer:=0;
 off_count integer:=0;
 relations constant text[]:=array['public.buklod_church_org_identity_verifications','public.buklod_open_discipleship_resources'];
 functions constant text[]:=array[
  'private.buklod_church_org_exact_admin_v1(uuid)',
  'private.buklod_open_discipleship_allowed_v1(uuid,boolean)',
  'public.buklod_submit_church_org_identity_v1(uuid,text)',
  'public.buklod_review_church_org_identity_v1(uuid,text,text)',
  'public.buklod_open_discipleship_permissions_v1(uuid)'];
BEGIN
 IF phase IS NULL OR phase NOT IN ('prepare','enable','rollback') OR receipt IS NULL THEN
  RAISE EXCEPTION 'Missing coordinated Open Discipleship phase';
 END IF;
 expected_phase:=case phase when 'prepare' then 'prepared' when 'enable' then 'enabled' else 'rolled_back' end;
 SELECT c.phase,c.evidence INTO actual_phase,stored_evidence
 FROM private.buklod_genesis_cutover_receipt_v1 c WHERE c.rollout_sha=receipt->>'releaseSha' FOR UPDATE;
 IF actual_phase IS DISTINCT FROM expected_phase OR stored_evidence IS DISTINCT FROM receipt THEN
  RAISE EXCEPTION 'Open Discipleship requires matching coordinated receipt';
 END IF;
 FOREACH r IN ARRAY relations LOOP
  rel:=to_regclass(r);
  IF rel IS NULL OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=rel AND relrowsecurity) THEN
   RAISE EXCEPTION 'Open Discipleship missing RLS relation';
  END IF;
  FOREACH p IN ARRAY array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
   IF has_table_privilege('anon',rel,p) OR has_table_privilege('service_role',rel,p) THEN
    RAISE EXCEPTION 'Open Discipleship unexpected non-member grant';
   END IF;
   desired:=p='SELECT' OR (p='INSERT' AND r=relations[2]);
   IF desired THEN
    IF has_table_privilege('authenticated',rel,p) THEN on_count:=on_count+1; ELSE off_count:=off_count+1; END IF;
   ELSIF has_table_privilege('authenticated',rel,p) THEN
    RAISE EXCEPTION 'Open Discipleship excessive member grant';
   END IF;
  END LOOP;
 END LOOP;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass(relations[1]) AND polname='church_identity_read')<>1 OR
    (SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass(relations[2]) AND polname IN ('open_discipleship_resource_read','open_discipleship_resource_insert'))<>2 THEN
  RAISE EXCEPTION 'Open Discipleship policy drift';
 END IF;
 FOREACH r IN ARRAY functions LOOP
  fn:=to_regprocedure(r);
  IF fn IS NULL OR has_function_privilege('anon',fn,'execute') OR has_function_privilege('service_role',fn,'execute') THEN
   RAISE EXCEPTION 'Open Discipleship function or ACL drift';
  END IF;
  IF has_function_privilege('authenticated',fn,'execute') THEN on_count:=on_count+1; ELSE off_count:=off_count+1; END IF;
 END LOOP;
 IF (on_count<>0 AND off_count<>0) OR (phase IN ('prepare','enable') AND on_count<>0) THEN
  RAISE EXCEPTION 'Open Discipleship mixed or unexpected active grants';
 END IF;
 IF phase='enable' THEN
  GRANT SELECT ON public.buklod_church_org_identity_verifications TO authenticated;
  GRANT SELECT,INSERT ON public.buklod_open_discipleship_resources TO authenticated;
  FOREACH r IN ARRAY functions LOOP
   EXECUTE 'GRANT EXECUTE ON FUNCTION '||to_regprocedure(r)||' TO authenticated';
  END LOOP;
 ELSIF phase='rollback' THEN
  REVOKE ALL ON public.buklod_church_org_identity_verifications,public.buklod_open_discipleship_resources FROM authenticated;
  FOREACH r IN ARRAY functions LOOP
   EXECUTE 'REVOKE ALL ON FUNCTION '||to_regprocedure(r)||' FROM authenticated';
  END LOOP;
 END IF;
END
$cutover$;

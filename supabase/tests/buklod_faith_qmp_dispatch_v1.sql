-- Isolated database only.
DO $acl$
BEGIN
 IF EXISTS(SELECT 1 FROM private.buklod_faith_qmp_dispatch_control_v1 WHERE enabled) THEN RAISE EXCEPTION 'Unexpected active dispatcher'; END IF;
 IF has_function_privilege('anon','public.buklod_dispatch_faith_qmp_v1(integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.buklod_dispatch_faith_qmp_v1(integer)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.buklod_dispatch_faith_qmp_v1(integer)','EXECUTE')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r
 WHERE has_table_privilege(r,'private.buklod_faith_qmp_dispatch_queue_v1','SELECT,INSERT,UPDATE,DELETE'))
 THEN RAISE EXCEPTION 'Unsafe dispatch ACL'; END IF;
END $acl$;

DO $audit$
BEGIN
 IF has_table_privilege('authenticated','private.buklod_faith_qmp_void_audit_v1','SELECT,INSERT,UPDATE,DELETE')
 OR has_function_privilege('anon','public.admin_resolve_buklod_faith_qmp_voided_v1(uuid,text)','EXECUTE')
 OR has_function_privilege('service_role','public.admin_resolve_buklod_faith_qmp_voided_v1(uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'Unsafe void review ACL'; END IF;
END $audit$;

-- The V4 extension must not permit any caller to activate or enqueue credits directly.
DO $quiz_dispatch_acl$
BEGIN
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r
 WHERE has_table_privilege(r,'private.buklod_faith_qmp_dispatch_control_v1','SELECT,INSERT,UPDATE,DELETE')
 OR has_function_privilege(r,'private.buklod_capture_faith_qmp_dispatch_v1()','EXECUTE')
 OR has_function_privilege(r,'private.buklod_faith_qmp_dispatch_holds_v1(text)','EXECUTE'))
 THEN RAISE EXCEPTION 'Unsafe V4 dispatch control or capture ACL'; END IF;
END $quiz_dispatch_acl$;

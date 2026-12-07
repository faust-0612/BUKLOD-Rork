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

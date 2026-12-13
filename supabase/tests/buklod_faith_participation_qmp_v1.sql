-- Isolated database only; no live database invocation.
DO $acl$
BEGIN
 IF EXISTS(SELECT 1 FROM private.buklod_faith_qmp_policy_v1 WHERE enabled)
 THEN RAISE EXCEPTION 'Faith policy unexpectedly enabled'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r
 WHERE has_table_privilege(r,'private.buklod_faith_qmp_policy_v1','SELECT,INSERT,UPDATE,DELETE')
 OR has_function_privilege(r,'private.buklod_credit_faith_participation_qmp_v1(uuid)','EXECUTE')
 OR has_function_privilege(r,'private.buklod_faith_qmp_evidence_holds_v1(text)','EXECUTE'))
 THEN RAISE EXCEPTION 'Untrusted faith QMP access'; END IF;
END $acl$;

-- New V4 daily quiz source types must remain unseeded and inaccessible to clients.
DO $quiz_acl$
BEGIN
 IF EXISTS(SELECT 1 FROM private.buklod_faith_qmp_policy_v1 WHERE activity_type IN ('bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'))
 THEN RAISE EXCEPTION 'Unexpected seeded V4 quiz weights'; END IF;
 IF has_function_privilege('authenticated','private.buklod_credit_faith_participation_qmp_v1(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Client may not award daily quiz QMP'; END IF;
END $quiz_acl$;

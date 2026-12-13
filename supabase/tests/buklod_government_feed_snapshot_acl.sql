-- Read-only regression: the official RSS snapshot is service-owned, not a direct member API.
DO $test$
DECLARE snapshot regclass := to_regclass('public.buklod_government_feed_snapshot');
  actor text; privilege text;
BEGIN
  IF snapshot IS NULL THEN RAISE EXCEPTION 'Government feed snapshot missing'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid=snapshot) THEN
    RAISE EXCEPTION 'Government feed snapshot RLS disabled';
  END IF;
  FOREACH actor IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF pg_catalog.has_table_privilege(actor,snapshot,privilege) THEN
        RAISE EXCEPTION 'Unexpected snapshot access for %: %',actor,privilege;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE'] LOOP
    IF NOT pg_catalog.has_table_privilege('service_role',snapshot,privilege) THEN
      RAISE EXCEPTION 'Trusted snapshot writer missing %',privilege;
    END IF;
  END LOOP;
END $test$;

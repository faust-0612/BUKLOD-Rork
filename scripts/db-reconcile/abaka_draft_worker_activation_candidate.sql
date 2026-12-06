-- Review candidate. Enable only after the MAIN Edge worker and provider are verified.
-- The daily scheduler and human publication use separate controls.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

DO $activate$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('public.buklod_abaka_auto_claim_v1()', 'e44d5311cff649f8b7d553776fd803f4'),
      ('public.buklod_abaka_auto_fail_v1(date,uuid,text)', '12c965738b964d7b5933ed23e97afa5d'),
      ('public.buklod_abaka_auto_save_v1(date,uuid,jsonb)', '8344ce44f57b2ce10b1f7b781908eace')
    ) AS f(signature, fingerprint)
    WHERE md5(pg_get_functiondef(to_regprocedure(signature))) IS DISTINCT FROM fingerprint
       OR has_function_privilege('anon', signature, 'EXECUTE')
       OR has_function_privilege('authenticated', signature, 'EXECUTE')
       OR NOT has_function_privilege('service_role', signature, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'ABAKA activation requires the reviewed service-only draft functions';
  END IF;

  IF (SELECT count(DISTINCT (book_no, chapter_no)) FROM public.bible_verses
      WHERE translation_code = 'KJV' AND book_no BETWEEN 1 AND 66) < 1000 THEN
    RAISE EXCEPTION 'ABAKA activation requires the KJV chapter corpus';
  END IF;

  UPDATE private.buklod_abaka_auto_cutover_v1
  SET enabled = true
  WHERE singleton AND NOT enabled;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ABAKA activation requires a disabled draft worker';
  END IF;
END
$activate$;

COMMIT;

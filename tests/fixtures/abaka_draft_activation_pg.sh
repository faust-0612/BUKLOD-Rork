#!/usr/bin/env bash
# Run in a disposable postgres:17 container with no network and a read-only checkout.
set -euo pipefail
cluster=$(mktemp -d)
chown postgres:postgres "$cluster"
runuser -u postgres -- initdb -D "$cluster/db" -U postgres -A trust --no-locale >/dev/null
runuser -u postgres -- pg_ctl -D "$cluster/db" -l "$cluster/log" -o "-k $cluster -c listen_addresses=''" -w start >/dev/null
trap 'runuser -u postgres -- pg_ctl -D "$cluster/db" -m immediate stop >/dev/null' EXIT
sql() { psql -X -h "$cluster" -U postgres -v ON_ERROR_STOP=1 "$@"; }
sql -Atc 'select inet_server_addr() is null' | grep -Fx t

for file in tests/fixtures/abaka-doctrine-postgres17-20261126.sql supabase/migrations/{20260902095300_show_faith_abc_points_v1,20261124005500_abaka_continuing_doctrine_rewards,20261124020500_abaka_doctrine_admin_authoring,20261129150000_buklod_abaka_original_evidence_v2,20261202103000_abaka_endless_draft_worker}.sql; do
  sql -f "$file" >"$cluster/setup.log" 2>&1 || { tail -25 "$cluster/setup.log"; exit 1; }
done
sql -c 'create table public.bible_verses(translation_code text, book_no int, chapter_no int, verse_no int, verse_text text)'
candidate=scripts/db-reconcile/abaka_draft_worker_activation_candidate.sql
if sql -f "$candidate" >"$cluster/rejection.log" 2>&1; then
  echo 'Expected activation without the corpus to fail' >&2
  exit 1
fi
grep -F 'ABAKA activation requires the KJV chapter corpus' "$cluster/rejection.log"
sql -Atc 'select not enabled from private.buklod_abaka_auto_cutover_v1 where singleton' | grep -Fx t
sql -c "insert into public.bible_verses select 'KJV', b, c, 1, 'Synthetic verse for fixture testing' from generate_series(1,66) b cross join generate_series(1,19) c"
sql -f "$candidate"
sql <<'SQL'
SET ROLE service_role;
DO $test$
DECLARE
  claimed jsonb;
  saved jsonb;
BEGIN
  claimed := public.buklod_abaka_auto_claim_v1();
  IF claimed->>'status' IS DISTINCT FROM 'claimed' THEN
    RAISE EXCEPTION 'Draft worker did not claim its first lease';
  END IF;
  saved := public.buklod_abaka_auto_save_v1(
    (claimed->>'day')::date, (claimed->>'token')::uuid,
    jsonb_build_object(
      'title', 'Synthetic acceptance lesson',
      'question', 'What evidence supports the lesson in this fixture?',
      'correct', 'A',
      'options', jsonb_build_array('Verified evidence', 'Unrelated answer', 'Unsupported statement', 'Missing context'),
      'blocks', jsonb_build_array(
        jsonb_build_object('kind','heading','text','Synthetic study heading'),
        jsonb_build_object('kind','body','text',repeat('Synthetic teaching for isolated database testing only. ',3),
          'refs',jsonb_build_array(jsonb_build_object('bookNo',(claimed->>'book')::int,'chapter',(claimed->>'chapter')::int,'verse',1,'label','Fixture reference'))),
        jsonb_build_object('kind','homework','text','Write a short reflection for this isolated test.')
      )
    )
  );
  IF saved->>'status' IS DISTINCT FROM 'saved' OR saved->>'published' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Expected the worker to save an unpublished draft';
  END IF;
  IF public.buklod_abaka_auto_claim_v1()->>'reason' IS DISTINCT FROM 'daily_limit_or_active' THEN
    RAISE EXCEPTION 'The worker accepted a second daily draft';
  END IF;
END
$test$;
RESET ROLE;
SQL
sql -Atc "select count(*) from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study' and not published" | grep -Fx 1
sql -Atc "select count(*) from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study' and published" | grep -Fx 0
echo ABAKA_DRAFT_ACTIVATION_FIXTURE_PASS

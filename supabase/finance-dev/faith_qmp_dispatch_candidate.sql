-- DEV only; no scheduled job, live installation, historical backfill or policy weights.
-- Transactional capture from canonical BP insert; client cannot enqueue arbitrary claims.
CREATE TABLE IF NOT EXISTS private.buklod_faith_qmp_dispatch_control_v1(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 effective_at timestamptz,
 CHECK(NOT enabled OR effective_at IS NOT NULL)
);
INSERT INTO private.buklod_faith_qmp_dispatch_control_v1(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS private.buklod_faith_qmp_dispatch_queue_v1(
 bp_id uuid PRIMARY KEY,
 activity_date date NOT NULL,
 enqueued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','RETRY','RECORDED','EXCLUDED','REVIEW')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 outcome text,
 finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS buklod_faith_dispatch_due_idx ON private.buklod_faith_qmp_dispatch_queue_v1(next_attempt_at,bp_id)
 WHERE state IN ('PENDING','RETRY');
ALTER TABLE private.buklod_faith_qmp_dispatch_control_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.buklod_faith_qmp_dispatch_queue_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.buklod_faith_qmp_dispatch_control_v1,private.buklod_faith_qmp_dispatch_queue_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.buklod_capture_faith_qmp_dispatch_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $capture$
BEGIN
 IF NEW.direction='credit' AND NEW.points>0 AND NEW.claim_state IN ('pending','claimed')
 AND NEW.activity_type IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification')
 AND EXISTS(SELECT 1 FROM private.buklod_faith_qmp_dispatch_control_v1 c
 WHERE c.singleton AND c.enabled AND NEW.created_at>=c.effective_at)
 THEN
 INSERT INTO private.buklod_faith_qmp_dispatch_queue_v1(bp_id,activity_date)
 VALUES(NEW.id,(NEW.created_at at time zone 'Asia/Manila')::date) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $capture$;
REVOKE ALL ON FUNCTION private.buklod_capture_faith_qmp_dispatch_v1() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS buklod_capture_faith_qmp_dispatch ON public.buklod_points_ledger;
CREATE TRIGGER buklod_capture_faith_qmp_dispatch AFTER INSERT ON public.buklod_points_ledger
 FOR EACH ROW EXECUTE FUNCTION private.buklod_capture_faith_qmp_dispatch_v1();

-- One bounded transaction, serialized by the open-month lock used by settlement.
-- No caller-provided identity or weights. Uncertain evidence never becomes a credit.
CREATE OR REPLACE FUNCTION public.buklod_dispatch_faith_qmp_v1(p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $worker$
DECLARE j record; v_result text; v_state text; v_n integer:=0; v_recorded integer:=0; v_review integer:=0;
 v_key text:=to_char(now() at time zone 'Asia/Manila','YYYY-MM'); v_limit integer:=least(greatest(coalesce(p_limit,20),1),50);
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Trusted dispatch required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.buklod_faith_qmp_dispatch_control_v1 WHERE singleton AND enabled)
 OR NOT EXISTS(SELECT 1 FROM private.buklod_pf_daily_weight_cutover_v1 WHERE singleton AND enabled AND first_period_key<=v_key)
 THEN RETURN jsonb_build_object('status','DISABLED','processed',0); END IF;
 PERFORM 1 FROM private.buklod_community_settlement_periods WHERE period_key=v_key AND status='OPEN' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','PERIOD_NOT_OPEN','processed',0); END IF;
 FOR j IN SELECT * FROM private.buklod_faith_qmp_dispatch_queue_v1
   WHERE state IN ('PENDING','RETRY') AND next_attempt_at<=now()
   ORDER BY next_attempt_at,bp_id LIMIT v_limit FOR UPDATE SKIP LOCKED
 LOOP
  BEGIN
   v_result:=private.buklod_credit_faith_participation_qmp_v1(j.bp_id);
   v_state:=CASE
    WHEN v_result IN ('RECORDED:QUALIFIED','ALREADY_RECORDED:QUALIFIED') THEN 'RECORDED'
    WHEN v_result IN ('RECORDED:DISQUALIFIED','ALREADY_RECORDED:DISQUALIFIED') THEN 'EXCLUDED'
    WHEN v_result IN ('POLICY_NOT_ACTIVE','RECORDER_NOT_ACTIVE','NOT_ACTIVE','PERIOD_NOT_OPEN','INELIGIBLE_IDENTITY')
      AND j.attempts<5 AND j.activity_date=(now() at time zone 'Asia/Manila')::date THEN 'RETRY'
    ELSE 'REVIEW' END;
  EXCEPTION WHEN OTHERS THEN
   -- Subtransaction rolls back partial award; only a bounded retry marker survives.
   v_result:='DISPATCH_ERROR:'||SQLSTATE;
   v_state:=CASE WHEN j.attempts<5 AND j.activity_date=(now() at time zone 'Asia/Manila')::date THEN 'RETRY' ELSE 'REVIEW' END;
  END;
  UPDATE private.buklod_faith_qmp_dispatch_queue_v1 SET state=v_state,outcome=v_result,attempts=attempts+1,
   next_attempt_at=now()+interval '2 minutes',finished_at=CASE WHEN v_state IN ('RECORDED','EXCLUDED','REVIEW') THEN now() END
  WHERE bp_id=j.bp_id;
  v_n:=v_n+1;
  v_recorded:=v_recorded+CASE WHEN v_state='RECORDED' THEN 1 ELSE 0 END;
  v_review:=v_review+CASE WHEN v_state='REVIEW' THEN 1 ELSE 0 END;
 END LOOP;
 RETURN jsonb_build_object('status','PROCESSED','processed',v_n,'recorded',v_recorded,'review',v_review);
END $worker$;
REVOKE ALL ON FUNCTION public.buklod_dispatch_faith_qmp_v1(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.buklod_dispatch_faith_qmp_v1(integer) TO service_role;

-- Queue gaps cannot silently disappear at settlement: pending/retry/review
-- remain an explicit coverage hold. No automatic historic credit or cash write.
CREATE OR REPLACE FUNCTION private.buklod_faith_qmp_dispatch_holds_v1(p_period_key text)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $holds$
 SELECT count(*) FROM private.buklod_faith_qmp_dispatch_queue_v1 q
 WHERE to_char(q.activity_date,'YYYY-MM')=p_period_key AND q.state IN ('PENDING','RETRY','REVIEW')
$holds$;
REVOKE ALL ON FUNCTION private.buklod_faith_qmp_dispatch_holds_v1(text) FROM PUBLIC,anon,authenticated,service_role;

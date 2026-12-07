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
 AND NEW.activity_type IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard')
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

-- Audited correction for a BP credit already voided by its authoritative owner.
-- No BP debit, cash adjustment, identity change or finalized-period rewrite.
CREATE TABLE IF NOT EXISTS private.buklod_faith_qmp_void_audit_v1(
 bp_id uuid PRIMARY KEY,
 qmp_event_id uuid UNIQUE,
 settlement_period_id uuid NOT NULL REFERENCES private.buklod_community_settlement_periods(id),
 actor_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 12 AND 500),
 reversed_qmp bigint NOT NULL CHECK(reversed_qmp>=0),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.buklod_faith_qmp_void_audit_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.buklod_faith_qmp_void_audit_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.buklod_faith_qmp_void_audit_immutable_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $immutable$
BEGIN RAISE EXCEPTION 'Faith QMP correction audit is immutable'; END $immutable$;
REVOKE ALL ON FUNCTION private.buklod_faith_qmp_void_audit_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS buklod_faith_qmp_void_audit_immutable ON private.buklod_faith_qmp_void_audit_v1;
CREATE TRIGGER buklod_faith_qmp_void_audit_immutable BEFORE UPDATE OR DELETE ON private.buklod_faith_qmp_void_audit_v1
 FOR EACH ROW EXECUTE FUNCTION private.buklod_faith_qmp_void_audit_immutable_v1();

CREATE OR REPLACE FUNCTION public.admin_resolve_buklod_faith_qmp_voided_v1(p_bp_id uuid,p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $resolve$
DECLARE v_actor uuid:=auth.uid(); l public.buklod_points_ledger%rowtype;
 p private.buklod_community_settlement_periods%rowtype;
 q private.buklod_community_qmp_events%rowtype;
 v_key text; v_amount bigint:=0; v_queued boolean; v_day date; v_original_user uuid;
BEGIN
 IF v_actor IS NULL OR NOT coalesce(public.buklod_is_system_admin(),false) THEN
  RAISE EXCEPTION 'System Admin required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_reason,''))) NOT BETWEEN 12 AND 500 THEN RAISE EXCEPTION 'Audited reason required'; END IF;
 IF EXISTS(SELECT 1 FROM private.buklod_faith_qmp_void_audit_v1 a WHERE a.bp_id=p_bp_id)
 THEN RETURN 'ALREADY_RESOLVED'; END IF;
 SELECT * INTO l FROM public.buklod_points_ledger WHERE id=p_bp_id;
 IF NOT FOUND OR l.direction<>'credit' OR l.claim_state<>'voided' OR (l.source_id IS NULL AND l.activity_type NOT IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'))
 OR l.activity_type NOT IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard')
 THEN RETURN 'VOIDED_RECEIPT_REQUIRED'; END IF;
 IF l.user_id=v_actor THEN RETURN 'SELF_REVIEW_FORBIDDEN'; END IF;
 v_day:=(l.created_at at time zone 'Asia/Manila')::date;
 v_original_user:=l.user_id;
 SELECT * INTO p FROM private.buklod_community_settlement_periods
 WHERE period_key=to_char(v_day,'YYYY-MM') AND status='OPEN' FOR UPDATE;
 IF NOT FOUND THEN RETURN 'CLOSED_PERIOD_REVIEW'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('buklod:faith-qmp:'||v_original_user::text,0));
 PERFORM 1 FROM private.buklod_faith_qmp_dispatch_queue_v1 WHERE bp_id=p_bp_id FOR UPDATE;
 v_queued:=FOUND;
 SELECT * INTO l FROM public.buklod_points_ledger WHERE id=p_bp_id FOR SHARE;
 IF NOT FOUND OR l.user_id IS DISTINCT FROM v_original_user OR l.claim_state<>'voided'
 OR l.direction<>'credit' OR (l.source_id IS NULL AND l.activity_type NOT IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard')) OR (l.created_at at time zone 'Asia/Manila')::date<>v_day
 OR l.activity_type NOT IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard')
 THEN RETURN 'VOIDED_RECEIPT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM private.buklod_faith_qmp_void_audit_v1 a WHERE a.bp_id=p_bp_id)
 THEN RETURN 'ALREADY_RESOLVED'; END IF;
 v_key:='faith-qmp:'||l.activity_type||':'||case when l.activity_type IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard') then l.id::text when l.activity_type='kl_episode_completion' then l.user_id::text||':'||l.source_id::text else l.source_id::text end;
 SELECT * INTO q FROM private.buklod_community_qmp_events WHERE source_event_key=v_key FOR UPDATE;
 IF FOUND THEN
  IF q.user_id IS DISTINCT FROM l.user_id OR q.settlement_period_id IS DISTINCT FROM p.id
   OR q.metadata->>'adapter' IS DISTINCT FROM 'faith-v1' OR q.metadata->>'bp_ledger_id' IS DISTINCT FROM p_bp_id::text
  THEN RETURN 'SOURCE_LINK_REVIEW'; END IF;
  IF q.state='QUALIFIED' AND q.qualification_state='QUALIFIED' AND q.total_qmp>0 THEN
   v_amount:=q.total_qmp;
   UPDATE private.buklod_community_qmp_accounts a
   SET qualified_qmp=a.qualified_qmp-v_amount,reversed_qmp=a.reversed_qmp+v_amount,updated_at=now()
   WHERE a.user_id=l.user_id AND a.settlement_period_id=p.id AND a.qualified_qmp>=v_amount;
   IF NOT FOUND THEN RAISE EXCEPTION 'QMP account adjustment not exact'; END IF;
   UPDATE private.buklod_community_qmp_events SET state='REVERSED',qualification_state='DISQUALIFIED',
     reason_code='AUDITED_VOIDED_BP' WHERE id=q.id;
  ELSIF q.state<>'DISQUALIFIED' THEN RETURN 'EVENT_STATE_REVIEW'; END IF;
 ELSIF NOT v_queued THEN RETURN 'SOURCE_NOT_CAPTURED'; END IF;
 INSERT INTO private.buklod_faith_qmp_void_audit_v1(bp_id,qmp_event_id,settlement_period_id,actor_id,reason,reversed_qmp)
 VALUES(p_bp_id,q.id,p.id,v_actor,trim(p_reason),v_amount);
 UPDATE private.buklod_faith_qmp_dispatch_queue_v1 SET state='EXCLUDED',outcome='AUDITED_VOIDED_BP',finished_at=now()
 WHERE bp_id=p_bp_id;
 RETURN CASE WHEN v_amount>0 THEN 'REVERSED' ELSE 'EXCLUDED' END;
END $resolve$;
REVOKE ALL ON FUNCTION public.admin_resolve_buklod_faith_qmp_voided_v1(uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_resolve_buklod_faith_qmp_voided_v1(uuid,text) TO authenticated;

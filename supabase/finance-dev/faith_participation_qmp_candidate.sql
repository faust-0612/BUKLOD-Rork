-- DEV standby only. No live install, trigger, scheduler, backfill or weights seeded.
-- Approval-source adapter, NOT a generic positive-BP conversion.
CREATE TABLE IF NOT EXISTS private.buklod_faith_qmp_policy_v1(
 rule_version text NOT NULL REFERENCES private.buklod_community_qmp_rule_versions(rule_version),
 activity_type text NOT NULL CHECK(activity_type IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard')),
 qmp_weight bigint NOT NULL CHECK(qmp_weight>0),
 enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(rule_version,activity_type)
);
ALTER TABLE private.buklod_faith_qmp_policy_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.buklod_faith_qmp_policy_v1 FROM PUBLIC,anon,authenticated,service_role;

-- Called by a trusted server after authoritative approval and BP award commit.
-- Candidate deliberately handles only same-Manila-day approval/credit; late or
-- historical approvals require an independently audited correction pathway.
CREATE OR REPLACE FUNCTION private.buklod_credit_faith_participation_qmp_v1(p_bp_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $award$
DECLARE
 l public.buklod_points_ledger%rowtype;
 p private.buklod_community_settlement_periods%rowtype;
 v_weight bigint; v_key text; v_event uuid; v_state text; v_initial_user uuid;
 v_approved_at timestamptz; v_approved boolean;
 v_day date := (now() at time zone 'Asia/Manila')::date;
BEGIN
 SELECT * INTO l FROM public.buklod_points_ledger WHERE id=p_bp_id;
 IF NOT FOUND OR l.activity_type NOT IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard') OR (l.source_id IS NULL AND l.activity_type NOT IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'))
   OR l.source_key IS NULL THEN RETURN 'UNSUPPORTED_SOURCE'; END IF;
 -- Disabled monthly cutover and unseeded per-rule policy both fail closed.
 IF NOT EXISTS(SELECT 1 FROM private.buklod_pf_daily_weight_cutover_v1 c
   WHERE c.singleton AND c.enabled AND c.first_period_key<=to_char(v_day,'YYYY-MM'))
 THEN RETURN 'NOT_ACTIVE'; END IF;
 SELECT * INTO p FROM private.buklod_community_settlement_periods
  WHERE period_key=to_char(v_day,'YYYY-MM') AND status='OPEN' FOR UPDATE;
 IF NOT FOUND THEN RETURN 'PERIOD_NOT_OPEN'; END IF;
 v_initial_user:=l.user_id;
 -- Follow period -> per-person adapter -> ledger -> policy -> source order.
 PERFORM pg_advisory_xact_lock(hashtextextended('buklod:faith-qmp:'||l.user_id::text,0));
 SELECT * INTO l FROM public.buklod_points_ledger WHERE id=p_bp_id FOR SHARE;
 IF NOT FOUND OR l.user_id IS DISTINCT FROM v_initial_user OR l.activity_type NOT IN ('daily_bible','devotional','kl_episode_completion','learning_progress_verification','abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard') OR (l.source_id IS NULL AND l.activity_type NOT IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard'))
  OR l.source_key IS NULL OR l.direction<>'credit' OR l.points<=0
  OR l.claim_state NOT IN ('pending','claimed') THEN RETURN 'INVALID_BP_RECEIPT'; END IF;
 SELECT w.qmp_weight INTO v_weight FROM private.buklod_faith_qmp_policy_v1 w
  WHERE w.rule_version=p.rule_version AND w.activity_type=l.activity_type AND w.enabled FOR SHARE;
 IF v_weight IS NULL THEN RETURN 'POLICY_NOT_ACTIVE'; END IF;
 v_key:='faith-qmp:'||l.activity_type||':'||case when l.activity_type IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard') then l.id::text when l.activity_type='kl_episode_completion' then l.user_id::text||':'||l.source_id::text else l.source_id::text end;
 SELECT e.id,e.state INTO v_event,v_state FROM private.buklod_community_qmp_events e
  WHERE e.source_event_key=v_key AND e.user_id=l.user_id;
 IF FOUND THEN RETURN 'ALREADY_RECORDED:'||v_state; END IF;
 IF (l.created_at at time zone 'Asia/Manila')::date<>v_day OR l.created_at>now()
 THEN RETURN 'CORRECTION_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.buklod_pf_persons i
   JOIN public.profiles pr ON pr.id=i.current_user_id
   WHERE i.current_user_id=l.user_id AND i.risk_status='CLEAR'
   AND pr.is_active AND pr.user_deactivated_at IS NULL
   AND NOT private.buklod_is_platform_official_v1(l.user_id)
   AND EXISTS(SELECT 1 FROM private.buklod_pf_user_links k WHERE k.user_id=l.user_id AND k.person_id=i.person_id))
 THEN RETURN 'INELIGIBLE_IDENTITY'; END IF;
 IF EXISTS(SELECT 1 FROM public.buklod_points_ledger x
   WHERE x.user_id=l.user_id AND x.source_id=l.source_id AND x.direction='debit')
 THEN RETURN 'BP_REVERSAL_REVIEW'; END IF;
 IF l.activity_type='daily_bible' THEN
   SELECT s.status='approved',s.reviewed_at INTO v_approved,v_approved_at
   FROM public.daily_bible_submissions s WHERE s.id=l.source_id AND s.user_id=l.user_id FOR SHARE;
 ELSIF l.activity_type='devotional' THEN
   SELECT s.status='approved',s.reviewed_at INTO v_approved,v_approved_at
   FROM public.devotional_reward_submissions s
   JOIN public.devotional_completions c ON c.id=s.completion_id AND c.user_id=s.user_id AND c.devotional_id=s.devotional_id
   WHERE s.id=l.source_id AND s.user_id=l.user_id AND c.completed_at IS NOT NULL FOR SHARE OF s,c;
 ELSIF l.activity_type='kl_episode_completion' THEN
   -- A released chapter may be shared by many members. The canonical BP key
   -- includes the reader; verify that reader's completed session and quiz.
   SELECT true,s.completed_at INTO v_approved,v_approved_at
   FROM public.kl_reading_sessions s JOIN public.kl_episodes k ON k.id=s.episode_id
   WHERE s.user_id=l.user_id AND s.episode_id=l.source_id AND s.completed_at IS NOT NULL
     AND k.status='approved' AND k.approved_at IS NOT NULL AND k.release_at<=s.completed_at
     AND l.source_key='kl:episode:'||l.user_id::text||':'||l.source_id::text
     AND EXISTS(SELECT 1 FROM public.kl_quiz_attempts a WHERE a.episode_id=s.episode_id
       AND a.user_id=s.user_id AND a.verified_at<=s.completed_at)
   FOR SHARE OF s,k;
 ELSIF l.activity_type='learning_progress_verification' THEN
   -- Only the learner's original, approved active attempt. Approver rewards
   -- and repeat attempts require separate mentoring/reward reconciliation.
   SELECT true,a.admin_reviewed_at INTO v_approved,v_approved_at
   FROM public.member_lesson_attempts a WHERE a.id=l.source_id AND a.user_id=l.user_id
    AND a.review_status='approved' AND a.is_active_attempt AND a.reset_at IS NULL
    AND a.supersedes_attempt_id IS NULL AND a.repeat_request_id IS NULL
    AND l.source_key='verification:learning:learner:'||l.user_id::text||':'||a.lesson_id::text
   FOR SHARE;
 ELSIF l.activity_type='abc_growth_lesson' THEN
   -- ABC progress stores the actual BP receipt ID, not a UUID source_id.
   SELECT true,a.completed_at INTO v_approved,v_approved_at
   FROM public.buklod_abc_growth_progress a WHERE a.point_ledger_id=l.id AND a.user_id=l.user_id
    AND a.source_key=l.source_key AND a.completed_at IS NOT NULL FOR SHARE;
 ELSE
   -- Only finalized V4 daily quiz evidence (not Arena, legacy R2/R3, or a raw score).
   SELECT true,a.completed_at INTO v_approved,v_approved_at
   FROM private.buklod_bible_v4_attempts a WHERE a.ledger_id=l.id AND a.user_id=l.user_id
     AND a.state='completed' AND l.activity_type='bible_quiz_'||a.difficulty
     AND a.points_awarded=l.points AND a.points_awarded>0
     AND l.source_key='bible_quiz:r3:'||a.local_date::text
   FOR SHARE;
 END IF;
 IF NOT coalesce(v_approved,false) OR v_approved_at IS NULL OR v_approved_at>l.created_at
   OR l.created_at>=v_approved_at+interval '5 minutes' THEN RETURN 'SOURCE_NOT_VERIFIED'; END IF;
 IF EXISTS(SELECT 1 FROM private.buklod_community_qmp_events e WHERE e.source_event_key=v_key
   OR (e.user_id=l.user_id AND (e.source_event_key=l.source_key OR e.metadata->>'bp_ledger_id'=l.id::text)))
 THEN RETURN 'EXISTING_QMP_REVIEW'; END IF;
 -- Reuse canonical recorder, including its anti-farming and account update logic.
 v_event:=private.buklod_community_qmp_record_event_v1(l.user_id,NULL,v_key,
   upper(l.activity_type),v_weight,0,'QUALIFIED','QUALIFIED','VERIFIED_FAITH_SOURCE',
   jsonb_build_object('bp_ledger_id',l.id,'source_id',l.source_id,'adapter','faith-v1'));
 IF v_event IS NULL THEN RETURN 'RECORDER_NOT_ACTIVE'; END IF;
 SELECT e.state INTO STRICT v_state FROM private.buklod_community_qmp_events e
  WHERE e.id=v_event AND e.user_id=l.user_id AND e.source_event_key=v_key AND e.settlement_period_id=p.id;
 RETURN 'RECORDED:'||v_state;
END $award$;
REVOKE ALL ON FUNCTION private.buklod_credit_faith_participation_qmp_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Read-only release/settlement diagnostic: flag invalidated evidence, not mutate
-- an approved source, BP credit, QMP history or cash on an uncertain match.
CREATE OR REPLACE FUNCTION private.buklod_faith_qmp_evidence_holds_v1(p_period_key text)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $holds$
 SELECT count(*) FROM private.buklod_community_qmp_events e
 JOIN private.buklod_community_settlement_periods p ON p.id=e.settlement_period_id
 LEFT JOIN public.buklod_points_ledger l ON l.id=CASE WHEN coalesce(e.metadata->>'bp_ledger_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (e.metadata->>'bp_ledger_id')::uuid END
 WHERE p.period_key=p_period_key AND e.metadata->>'adapter'='faith-v1' AND e.state='QUALIFIED'
 AND (
 l.id IS NULL OR l.user_id IS DISTINCT FROM e.user_id OR l.direction IS DISTINCT FROM 'credit'
 OR l.claim_state NOT IN ('pending','claimed')
 OR e.source_event_key IS DISTINCT FROM 'faith-qmp:'||l.activity_type||':'||case when l.activity_type IN ('abc_growth_lesson','bible_quiz_easy','bible_quiz_medium','bible_quiz_hard') then l.id::text when l.activity_type='kl_episode_completion' then l.user_id::text||':'||l.source_id::text else l.source_id::text end
 OR EXISTS(SELECT 1 FROM public.buklod_points_ledger x WHERE x.user_id=l.user_id AND x.source_id=l.source_id AND x.direction='debit')
 OR NOT (
  (l.activity_type='daily_bible' AND EXISTS(SELECT 1 FROM public.daily_bible_submissions s WHERE s.id=l.source_id AND s.user_id=l.user_id AND s.status='approved'))
  OR (l.activity_type='devotional' AND EXISTS(SELECT 1 FROM public.devotional_reward_submissions s JOIN public.devotional_completions c
    ON c.id=s.completion_id AND c.user_id=s.user_id AND c.devotional_id=s.devotional_id AND c.completed_at IS NOT NULL
    WHERE s.id=l.source_id AND s.user_id=l.user_id AND s.status='approved'))
  OR (l.activity_type='kl_episode_completion' AND EXISTS(SELECT 1 FROM public.kl_reading_sessions s
    JOIN public.kl_episodes k ON k.id=s.episode_id WHERE s.user_id=l.user_id AND s.episode_id=l.source_id
    AND s.completed_at IS NOT NULL AND k.status='approved' AND k.approved_at IS NOT NULL AND k.release_at<=s.completed_at
    AND l.source_key='kl:episode:'||l.user_id::text||':'||l.source_id::text
    AND EXISTS(SELECT 1 FROM public.kl_quiz_attempts a WHERE a.episode_id=s.episode_id AND a.user_id=s.user_id
      AND a.verified_at<=s.completed_at)))
  OR (l.activity_type='learning_progress_verification' AND EXISTS(SELECT 1 FROM public.member_lesson_attempts a
    WHERE a.id=l.source_id AND a.user_id=l.user_id AND a.review_status='approved'
    AND a.is_active_attempt AND a.reset_at IS NULL AND a.supersedes_attempt_id IS NULL AND a.repeat_request_id IS NULL
    AND a.admin_reviewed_at<=l.created_at AND l.created_at<a.admin_reviewed_at+interval '5 minutes'
    AND l.source_key='verification:learning:learner:'||l.user_id::text||':'||a.lesson_id::text))
  OR (l.activity_type='abc_growth_lesson' AND EXISTS(SELECT 1 FROM public.buklod_abc_growth_progress a
    WHERE a.point_ledger_id=l.id AND a.user_id=l.user_id AND a.source_key=l.source_key
    AND a.completed_at<=l.created_at AND l.created_at<a.completed_at+interval '5 minutes'))
  OR (l.activity_type IN ('bible_quiz_easy','bible_quiz_medium','bible_quiz_hard') AND EXISTS(SELECT 1 FROM private.buklod_bible_v4_attempts a
    WHERE a.ledger_id=l.id AND a.user_id=l.user_id AND a.state='completed'
    AND l.activity_type='bible_quiz_'||a.difficulty AND a.points_awarded=l.points AND a.points_awarded>0
    AND l.source_key='bible_quiz:r3:'||a.local_date::text
    AND a.completed_at<=l.created_at AND l.created_at<a.completed_at+interval '5 minutes'))
 ))
$holds$;
REVOKE ALL ON FUNCTION private.buklod_faith_qmp_evidence_holds_v1(text) FROM PUBLIC,anon,authenticated,service_role;

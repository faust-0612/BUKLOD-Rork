-- Disposable PGlite only. A send receipt proves message delivery. Neither the
-- send response nor a read cursor links the message to an eligible award.
BEGIN;
CREATE TEMP TABLE connect_send_receipts (
 message_id uuid PRIMARY KEY, sender_id uuid NOT NULL, created_at timestamptz NOT NULL
);
CREATE TEMP VIEW connect_evidence_review AS
 SELECT l.id, false AS eligible,
 CASE WHEN l.claim_state = 'voided' THEN 'REVOKED'
      WHEN s.sender_id IS DISTINCT FROM l.user_id THEN 'MEMBER_UNVERIFIED'
      WHEN count(*) OVER (PARTITION BY l.source_id) > 1 THEN 'AMBIGUOUS_RECEIPTS'
      ELSE 'AWARD_LINK_UNVERIFIED' END AS hold_reason
 FROM public.buklod_points_ledger l
 LEFT JOIN connect_send_receipts s ON s.message_id = l.source_id
 WHERE l.activity_type = 'fixture_connect_participation';

DO $fixture$
DECLARE
 member_id uuid := '00000000-0000-4000-8000-000000000001';
 message_id uuid := '00000000-0000-4000-8000-000000000901';
 original_id uuid := '00000000-0000-4000-8000-000000000902';
 duplicate_id uuid := '00000000-0000-4000-8000-000000000903';
 evidence record;
 dispatch_result jsonb;
 events_before bigint;
 accounts_before jsonb;
BEGIN
 SELECT count(*) INTO events_before FROM private.buklod_community_qmp_events;
 SELECT jsonb_agg(to_jsonb(a) ORDER BY user_id,settlement_period_id) INTO accounts_before
 FROM private.buklod_community_qmp_accounts a;
 INSERT INTO connect_send_receipts VALUES(message_id,member_id,now());
 INSERT INTO public.buklod_points_ledger VALUES
 (original_id,member_id,'credit',1,'fixture_connect_participation','fixture:original',message_id,now(),'pending');
 IF (SELECT hold_reason FROM connect_evidence_review WHERE id=original_id) IS DISTINCT FROM 'AWARD_LINK_UNVERIFIED'
 OR private.buklod_credit_faith_participation_qmp_v1(original_id) IS DISTINCT FROM 'UNSUPPORTED_SOURCE'
 THEN RAISE EXCEPTION 'Unlinked original accepted'; END IF;

 INSERT INTO public.buklod_points_ledger VALUES
 (duplicate_id,member_id,'credit',1,'fixture_connect_participation','fixture:duplicate',message_id,now(),'pending');
 IF (SELECT count(*) FROM connect_evidence_review WHERE hold_reason='AMBIGUOUS_RECEIPTS') <> 2
 THEN RAISE EXCEPTION 'Conflicting claims were not both held'; END IF;
 FOR evidence IN SELECT id FROM connect_evidence_review ORDER BY id LOOP
  IF private.buklod_credit_faith_participation_qmp_v1(evidence.id) IS DISTINCT FROM 'UNSUPPORTED_SOURCE'
  THEN RAISE EXCEPTION 'Duplicate or replay accepted'; END IF;
 END LOOP;
 UPDATE public.buklod_points_ledger SET user_id='00000000-0000-4000-8000-000000000002' WHERE id=duplicate_id;
 IF (SELECT hold_reason FROM connect_evidence_review WHERE id=duplicate_id) IS DISTINCT FROM 'MEMBER_UNVERIFIED'
 OR private.buklod_credit_faith_participation_qmp_v1(duplicate_id) IS DISTINCT FROM 'UNSUPPORTED_SOURCE'
 THEN RAISE EXCEPTION 'Other member accepted'; END IF;
 UPDATE public.buklod_points_ledger SET claim_state='voided' WHERE id=original_id;
 IF (SELECT hold_reason FROM connect_evidence_review WHERE id=original_id) IS DISTINCT FROM 'REVOKED'
 OR private.buklod_credit_faith_participation_qmp_v1(original_id) IS DISTINCT FROM 'UNSUPPORTED_SOURCE'
 THEN RAISE EXCEPTION 'Revoked replay accepted'; END IF;
 PERFORM set_config('fixture.actor','service_role',true);
 dispatch_result := public.buklod_dispatch_faith_qmp_v1(20);
 IF dispatch_result->>'status' IS DISTINCT FROM 'PROCESSED'
 OR EXISTS(SELECT FROM private.buklod_faith_qmp_dispatch_queue_v1 WHERE bp_id IN (original_id,duplicate_id))
 OR EXISTS(SELECT FROM connect_evidence_review WHERE eligible)
 OR (SELECT count(*) FROM private.buklod_community_qmp_events) <> events_before
 OR (SELECT jsonb_agg(to_jsonb(a) ORDER BY user_id,settlement_period_id) FROM private.buklod_community_qmp_accounts a)
    IS DISTINCT FROM accounts_before
 THEN RAISE EXCEPTION 'Unexpected dispatch, event or account change'; END IF;
END $fixture$;
ROLLBACK;

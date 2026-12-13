-- Standby evidence only. Capture new canonical audit inserts after explicit cutover.
CREATE TABLE private.buklod_referral_provenance_control_v1 (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  effective_at timestamptz,
  CHECK (NOT enabled OR effective_at IS NOT NULL)
);
INSERT INTO private.buklod_referral_provenance_control_v1 DEFAULT VALUES;

CREATE TABLE private.buklod_referral_qualification_links_v1 (
  referral_id uuid NOT NULL,
  role_name text NOT NULL CHECK (role_name IN ('referrer','referred')),
  qualification_audit_id bigint NOT NULL REFERENCES private.buklod_r38_economy_audit_log(id),
  qualified_at timestamptz NOT NULL,
  effective_day date NOT NULL,
  original_user_id uuid NOT NULL,
  bp_id uuid NOT NULL UNIQUE REFERENCES public.buklod_points_ledger(id),
  PRIMARY KEY (referral_id,role_name)
);
ALTER TABLE private.buklod_referral_provenance_control_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.buklod_referral_qualification_links_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.buklod_referral_provenance_control_v1, private.buklod_referral_qualification_links_v1
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.buklod_link_referral_qualification_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $capture$
DECLARE
  s private.buklod_r38_referral_state%ROWTYPE;
  cutoff timestamptz;
  role_record record;
  receipt_ids uuid[];
BEGIN
  SELECT effective_at INTO cutoff FROM private.buklod_referral_provenance_control_v1
    WHERE singleton AND enabled FOR SHARE;
  IF cutoff IS NULL OR NEW.created_at < cutoff THEN RETURN NEW; END IF;
  SELECT state.* INTO s FROM private.buklod_r38_referral_state state
    JOIN public.buklod_referrals r ON r.id=state.referral_id AND r.referrer_id=state.referrer_user_id
      AND r.referred_id=state.referred_user_id AND r.referrer_id<>r.referred_id
    WHERE state.referral_id::text=NEW.target_id AND state.canonical_state='ACTIVE_REFERRAL'
      AND state.qualified_at BETWEEN cutoff AND NEW.created_at
      AND state.disqualified_at IS NULL AND state.fraud_blocked_at IS NULL
      AND to_jsonb(state)=NEW.after_state FOR SHARE OF state,r;
  IF NOT FOUND OR NEW.event_key IS DISTINCT FROM
    ('referral-state:'||NEW.target_id||':ACTIVE_REFERRAL:'||s.qualified_at::text)
    OR NEW.before_state->>'qualified_at' IS NOT NULL
    OR (NEW.before_state IS NOT NULL AND
      coalesce(NEW.before_state->>'canonical_state','') NOT IN ('JOINED','QUALIFYING','INVITED'))
    OR (s.qualified_at AT TIME ZONE 'Asia/Manila')::date <>
       (NEW.created_at AT TIME ZONE 'Asia/Manila')::date
    OR EXISTS (SELECT 1 FROM private.buklod_r38_economy_audit_log prior
      WHERE prior.target_type='REFERRAL' AND prior.target_id=NEW.target_id
        AND prior.action='REFERRAL_STATE_EVALUATED' AND prior.id<>NEW.id
        AND prior.after_state->>'qualified_at' IS NOT NULL)
  THEN RETURN NEW; END IF;
  FOR role_record IN SELECT * FROM (VALUES
    ('referrer',s.referrer_user_id,'referral','referral:verified:v2:'),
    ('referred',s.referred_user_id,'referral_new_member','referral:welcome:v2:')
  ) AS roles(role_name,recipient,activity,key_prefix)
  LOOP
    -- Require exactly one candidate, including conflicting owners or source IDs.
    SELECT array_agg(l.id) INTO receipt_ids FROM public.buklod_points_ledger l
      WHERE l.source_key=role_record.key_prefix||NEW.target_id
         OR (l.source_id=s.referral_id AND l.activity_type=role_record.activity);
    IF cardinality(receipt_ids)=1 THEN
      INSERT INTO private.buklod_referral_qualification_links_v1
        (referral_id,role_name,qualification_audit_id,qualified_at,effective_day,original_user_id,bp_id)
      SELECT s.referral_id,role_record.role_name,NEW.id,s.qualified_at,
        (s.qualified_at AT TIME ZONE 'Asia/Manila')::date,l.user_id,l.id
      FROM public.buklod_points_ledger l WHERE l.id=receipt_ids[1]
        AND l.user_id=role_record.recipient AND l.source_id=s.referral_id
        AND l.activity_type=role_record.activity AND l.source_key=role_record.key_prefix||NEW.target_id
        AND l.direction='credit' AND l.claim_state IN ('pending','claimed')
        AND l.created_at BETWEEN cutoff AND NEW.created_at
        AND (l.created_at AT TIME ZONE 'Asia/Manila')::date=(s.qualified_at AT TIME ZONE 'Asia/Manila')::date
        AND NOT EXISTS (SELECT 1 FROM public.buklod_points_ledger debit
          WHERE debit.user_id=l.user_id AND debit.direction='debit' AND debit.source_id=s.referral_id)
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  RETURN NEW;
END $capture$;
REVOKE ALL ON FUNCTION private.buklod_link_referral_qualification_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER buklod_link_referral_qualification AFTER INSERT ON private.buklod_r38_economy_audit_log
  FOR EACH ROW WHEN (NEW.action='REFERRAL_STATE_EVALUATED' AND NEW.target_type='REFERRAL'
    AND NEW.change_state->>'new_state'='ACTIVE_REFERRAL')
  EXECUTE FUNCTION private.buklod_link_referral_qualification_v1();

-- Invalidation evidence stays addressable after a later requalification. No financial writes.
CREATE VIEW private.buklod_referral_invalidation_links_v1 AS
SELECT a.id AS invalidation_audit_id,l.*
FROM private.buklod_r38_economy_audit_log a
JOIN private.buklod_referral_qualification_links_v1 l ON a.target_id=l.referral_id::text
WHERE a.action='REFERRAL_STATE_EVALUATED' AND a.target_type='REFERRAL'
  AND a.id>l.qualification_audit_id
  AND a.after_state->>'canonical_state' IN ('DISQUALIFIED','BLOCKED_FRAUD')
  AND a.after_state->>'referral_id'=l.referral_id::text;
REVOKE ALL ON private.buklod_referral_invalidation_links_v1 FROM PUBLIC,anon,authenticated,service_role;

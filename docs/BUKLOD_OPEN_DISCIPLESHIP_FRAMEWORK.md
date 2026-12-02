# BUKLOD Open Discipleship Framework

One Gospel. Diverse Curricula. Shared Mission.

## Phase 1 (this change)
- Public institutional statement in About BUKLOD and Faith Formation, single source of truth.
- Cluster resource classification: general, local church curriculum, shared ministry resource; attribution required for non-general materials. Existing private scope resource policies remain authoritative.
- Existing official curriculum, assessments, mentoring, reward ledger, and public Wall behavior are unchanged.
- Migration must be applied and verified before releasing classification UI. Older clients continue to create general resources through the database default.

## Remaining release work (not represented as implemented)
- Church-admin managed structured curricula (versioned lessons, rights, Scripture, assessment rubrics, scope assignments and audit).
- Separate independent church recognition and official platform equivalency review; no self-approval for platform BP.
- Mentoring integration with immutable approved lesson version, individual confirmations, existing intervals, duplicate-photo/session/reward protections and per-mentee assessment.
- Extend scope and system admin monitoring with separate pathway labels, monthly recognition, consent-safe reporting and cross-tenant authorization tests.
- Shared library publication requires separate rights, content moderation and review; no automatic public exposure of local materials.

## Release gates
Verify migration/RLS against staging, native and browser parity, approved official mentoring/reward behavior, and exact production runtime RC. No new project or production changes are authorized by this branch alone.

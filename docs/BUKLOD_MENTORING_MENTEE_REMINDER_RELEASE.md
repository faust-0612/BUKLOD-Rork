# Mentee progress reminder — Genesis consolidated release intake

The Cluster Admin Home card uses a read-only actor-bound report. Progress is based on official approved records; age reminders are advisory, not the mentor accountability penalty clock. No private learning content is placed in notifications.

## Deployment order (RC only until verified)
1. Reconcile existing Genesis production baseline, all mentoring candidates and backend standby inventory. Run all mentoring source tests, TypeScript and existing production export gates.
2. Install candidates in a disposable reconciled local database using `scripts/db-reconcile/test-mentoring-candidates-local.sh`. Verify authenticated same-scope admin, cross-scope/member/anon denial, opt-out, exemption, valid pending, approved pause, no available lesson, completion, interval and independent verification fixtures. Verify actual notification queue and exact Cluster Home navigation on mobile and web.
3. Install the progress and reminder SQL only after prerequisite mentoring candidates and DB release approval. Run the named scheduler registration script `scripts/db-reconcile/mentoring_mentee_reminder_schedule_candidate.sql` with delivery disabled. Confirm one cron job, ACLs, RLS and disabled no-op.
4. Enable delivery only after successful authenticated fixture, actual queue and runtime checks and exact release authorization. The shared notification queue is reused. Weekly repeat or severity escalation, max one per mentor/scope/day, 25 actors per 15-minute batch, 08:00–19:59 Manila. Generic lock-screen copy. No new Supabase project or native changes.
5. Verify delivery, tap route, opt-out, duplicate prevention, failure count, and production OTA receipt. Rollback disables delivery first; historical legitimate progress and rewards remain untouched.

Production was inspected read-only: existing queue, scope membership function, platform official guard, assigned_at column and pg_cron exist. New progress/reminder RPCs were absent. No disposable remote development branch was available. Do not treat source checks as database or push delivery verification.

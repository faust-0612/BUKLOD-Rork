import { useEffect, useRef } from 'react';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { buklodAdsTestMode } from '@/lib/buklodAdUnits';

// Static inventory only: no raw route, post, account, device or session identifiers.
export const COVERAGE_PLACEMENTS = ["new_home_first_view","profile_first_view","connect_personal_first_view","connect_community_first_view","public_wall_entry","organization_scope_home_first_view","organization_scope_home_mid_view","cluster_scope_home_first_view","cluster_scope_home_mid_view","cluster_command_first_view","cluster_command_mid_view","cluster_directory_first_view","org_wall_entry","cluster_wall_entry","scope_wall_entry","home_bottom_banner","home_generic","profile_generic","cluster_generic","bible_generic","devotion_generic","devotional_reflection_before_submit","learning_directory_banner","abaka_directory_banner","kl_chapter_directory_banner","special_events_directory_banner","academy_pathways_banner","community_post_detail_native","home_native_sponsored","profile_native_sponsored","connect_native_sponsored","connect_inbox_banner"] as const;
export const COVERAGE_OUTCOMES = ["slot_seen","eligible","policy_blocked","sdk_pending","consent_blocked","offline","unit_missing","viewport_pending","cooldown"] as const;
type Outcome = typeof COVERAGE_OUTCOMES[number];
type Row = { event_key: string; placement_id: string; outcome: Outcome; runtime_version: string };
const allowed = new Set<string>(COVERAGE_PLACEMENTS);
const pending: Row[] = [];
const MAX_PENDING = 60;
const BATCH_SIZE = 20;
let timer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;
let unavailable = false;
let sequence = 0;
const bootNonce = Math.random().toString(36).slice(2,12);
function schedule(delay = 45_000) {
  if (timer || flushing || unavailable || !pending.length) return;
  timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
}
async function flush() {
  if (flushing || unavailable || !pending.length) return;
  flushing = true;
  const batch = pending.splice(0, BATCH_SIZE);
  try {
    const { error } = await (supabase as any).rpc('record_buklod_ad_coverage_v2', { p_events: batch });
    if (error) {
      // Older backend is deliberately compatible: never send coverage events
      // to v1, which maps unknown event types to ad_failed.
      if (['PGRST202','42883','42501'].includes(String(error.code))) {
        unavailable = true; pending.length = 0; return;
      }
      throw error;
    }
  } catch {
    // One bounded queue, same event keys on retry, no navigation dependency.
    pending.unshift(...batch);
    if (pending.length > MAX_PENDING) pending.length = MAX_PENDING;
  } finally {
    flushing = false;
    schedule();
  }
}
function enqueue(placementId: string, outcome: Outcome) {
  if (Platform.OS !== 'android' || buklodAdsTestMode || unavailable || !allowed.has(placementId)) return;
  if (pending.length >= MAX_PENDING) return;
  const runtime = Constants.expoConfig?.runtimeVersion;
  const runtimeVersion = typeof runtime === 'string' ? runtime.slice(0,80) : 'unknown';
  pending.push({event_key: 'cov2-'+Date.now().toString(36)+'-'+bootNonce+'-'+(++sequence).toString(36), placement_id: placementId, outcome, runtime_version: runtimeVersion});
  schedule();
}
type Inputs = { active: boolean; focused: boolean; placementId: string; routeSafe: boolean; ready: boolean; consent: boolean; online: boolean; hasUnit: boolean; visible: boolean; coolingDown: boolean };
export function coverageOutcome(s: Inputs): Outcome {
  if (!s.routeSafe) return 'policy_blocked';
  if (!s.ready) return 'sdk_pending';
  if (!s.consent) return 'consent_blocked';
  if (!s.online) return 'offline';
  if (!s.hasUnit) return 'unit_missing';
  if (!s.visible) return 'viewport_pending';
  if (s.coolingDown) return 'cooldown';
  return 'eligible';
}
// A slot opportunity is not a unique user visit or a billable impression.
// Count each reason at most once per mounted focused period, and only for
// approved fixed placements. No feed-row IDs, no SDK calls, no display changes.
export function useBuklodAdCoverage(s: Inputs) {
  const seen = useRef(new Set<Outcome>());
  const identity = useRef('');
  const {active, focused, placementId: slotId, routeSafe, ready, consent, online, hasUnit, visible, coolingDown} = s;
  const placementId = /^connect_(?:personal|community_[a-z0-9_]+)_inline_\d+$/.test(slotId) ? 'connect_inbox_banner' : slotId;
  useEffect(() => {
    if (identity.current !== placementId || !focused || !active) {
      seen.current.clear(); identity.current = placementId;
    }
    if (!active || !focused || !allowed.has(placementId)) return;
    const add = (outcome: Outcome) => {
      if (seen.current.has(outcome)) return;
      seen.current.add(outcome); enqueue(placementId, outcome);
    };
    add('slot_seen');
    add(coverageOutcome({active, focused, placementId, routeSafe, ready, consent, online, hasUnit, visible, coolingDown}));
  }, [active, focused, placementId, routeSafe, ready, consent, online, hasUnit, visible, coolingDown]);
}

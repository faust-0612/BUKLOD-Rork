import type { BuklodClaimCard } from './buklodPointsAdBonus';
import type { BuklodClaimGroup, BuklodPointsDashboard } from './buklodRewards';

// A missing balance must not be normalized into an authoritative zero.
export function receiptAmount(value: unknown): number {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return NaN;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : NaN;
}

// Call only after the individual event RPC (or an owner-scoped ledger read)
// confirms this exact credit. Never compute the wallet by adding card points.
export function confirmedClaimView(
  card: BuklodClaimCard, groupKey: string,
  cards: BuklodClaimCard[], groups: BuklodClaimGroup[],
  dashboard: BuklodPointsDashboard | null,
  receipt: { claimed_points: number; available_points: number; lifetime_points: number },
) {
  const { claimed_points, available_points, lifetime_points } = receipt;
  const group = groups.find(item => item.group_key === groupKey);
  if (!dashboard || !group || !card.ledger_id || !card.event_id ||
      !Number.isSafeInteger(claimed_points) || claimed_points <= 0 || claimed_points !== card.points ||
      !Number.isSafeInteger(available_points) || available_points < 0 ||
      !Number.isSafeInteger(lifetime_points) || lifetime_points < claimed_points ||
      lifetime_points < dashboard.lifetime_points ||
      !Number.isSafeInteger(group.event_count) || group.event_count < 1 ||
      !Number.isSafeInteger(group.total_points) || group.total_points < claimed_points ||
      (group.event_count === 1) !== (group.total_points === claimed_points)) return null;

  const remaining = cards.filter(item => item.ledger_id !== card.ledger_id && item.event_id !== card.event_id);
  if (remaining.length !== cards.length - 1 ||
      !cards.some(item => item.ledger_id === card.ledger_id && item.event_id === card.event_id)) return null;
  const pending = groups.map(item => item !== group ? item : {
    ...group, event_count: group.event_count - 1, total_points: group.total_points - claimed_points,
  }).filter(item => item.event_count > 0);
  return {
    cards: remaining, groups: pending,
    dashboard: {
      ...dashboard, total_points: lifetime_points, lifetime_points, available_points,
      weekly_rank: null, monthly_rank: null, all_time_rank: null,
      pending_claimable_points: pending.reduce((sum, item) => sum + item.total_points, 0),
    },
  };
}

export function markClaimed<T extends { id: string; claim_state: string | null }>(history: T[], ledgerId: string) {
  return history.map(row => row.id === ledgerId ? { ...row, claim_state: 'claimed' } : row);
}

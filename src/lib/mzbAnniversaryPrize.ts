// Presentation only. Never seed the admin form or the participation controls.
export const PLANNED_MZB_PRIZE = 'Infinix HOT 60i 5G';

export function mzbPrizeDisplay(event: {
  phase: 'pending' | 'open' | 'closed' | 'drawn';
  prize?: string | null;
} | null) {
  if (!event || event.phase === 'pending') {
    return {
      label: 'Planned grand prize',
      model: PLANNED_MZB_PRIZE,
      status: event ? 'Not open yet' : 'Check event status',
    };
  }
  // Only the official snapshot can name a confirmed prize.
  return { label: 'Grand prize', model: event.prize?.trim() || 'Check event status', status: null };
}

// The snapshot's slot count is account-specific. Only the RPC can check all entrants.
export function canReviewMzbPrizeCorrection(admin: boolean, event: {
  phase: string; prize?: string; joined: boolean; total_slots: number;
} | null) {
  return admin && event?.phase === 'open' && event.prize === '10000'
    && event.joined === false && event.total_slots === 0;
}

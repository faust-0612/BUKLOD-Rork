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
  phase: string; prize?: string; joined: boolean; total_slots: number; has_participants?: boolean;
} | null) {
  return admin && event?.phase === 'open' && event.prize === '10000'
    && !event.has_participants && event.joined === false && event.total_slots === 0;
}

export type MzbPrizeChoice = 'accept' | 'keep' | 'withdraw' | 'join';
export type MzbPrizeAction = 'propose' | 'apply' | MzbPrizeChoice;
export type MzbPrizeNotice = {
  version: string; original: string; proposed: string; applied: boolean;
  choice: MzbPrizeChoice | null; receipt: string | null; unanimous?: boolean;
};

type TermsView = {
  phase: string; prize?: string; joined: boolean; eligible: boolean;
  has_participants?: boolean; prize_notice?: MzbPrizeNotice; authorization_reference?: string;
};

export function mzbPrizeActions(admin: boolean, event: TermsView | null): MzbPrizeAction[] {
  if (!event || event.phase !== 'open') return [];
  const notice = event.prize_notice;
  if (!notice) return admin && event.has_participants && event.prize === '10000' ? ['propose'] : [];
  if (!notice.version || notice.original !== '10000' || notice.proposed !== PLANNED_MZB_PRIZE ||
      notice.choice === 'withdraw') return [];
  if (notice.applied) {
    return !admin && !event.joined && event.eligible && event.prize === notice.proposed ? ['join'] : [];
  }
  if (notice.applied !== false || event.prize !== notice.original) return [];
  if (admin) return notice.unanimous === true && event.authorization_reference?.trim() &&
    !/^no need/i.test(event.authorization_reference.trim()) ? ['apply'] : [];
  if (!event.joined || !event.eligible) return [];
  if (notice.choice === 'accept') return ['keep', 'withdraw'];
  if (notice.choice === 'keep') return ['accept', 'withdraw'];
  return notice.choice === null ? ['keep', 'accept', 'withdraw'] : [];
}

export function mzbPrizeReceiptMatches(result: {
  decision?: string; version?: string; receipt?: string;
} | null, action: string, version: string | null) {
  return !!result?.receipt && result.decision === action && !!result.version &&
    (action === 'propose' ? result.version === result.receipt : result.version === version);
}

/** Owner-approved operational targets; not a quota or automatic upgrade. */
export const BUKLOD_RESOURCE_BUDGETS = {
  database: { target: 300_000_000, warning: 400_000_000 },
  storage: { target: 600_000_000, warning: 800_000_000 },
  cachedEgress: { target: 3_000_000_000, warning: 4_000_000_000 },
  uncachedEgress: { target: 3_000_000_000, warning: 4_000_000_000 },
} as const;
export const BUKLOD_MIN_COST_COVERAGE = 2;
type BudgetKey = keyof typeof BUKLOD_RESOURCE_BUDGETS;
export function assessResourceBudget(key: BudgetKey, bytes: unknown) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return 'unknown';
  const budget = BUKLOD_RESOURCE_BUDGETS[key];
  return bytes >= budget.warning ? 'warning' : bytes > budget.target ? 'above-target' : 'within-target';
}
const money = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
  Number.isSafeInteger(Math.round(value * 100)) ? Math.round(value * 100) : null;

/** Only caller-attested, source-backed inputs. Never grants permission to upgrade. */
export function assessOperatingCostCoverage(netRevenuePhp: unknown, operatingCostPhp: unknown, confirmed: boolean) {
  const net = money(netRevenuePhp), cost = money(operatingCostPhp);
  if (!confirmed || net === null || cost === null) return { status: 'unavailable' as const, ratio: null, surplusPhp: null };
  const surplusPhp = (net - cost) / 100;
  if (cost === 0) return { status: 'zero-recorded-cost' as const, ratio: null, surplusPhp };
  return { status: net / cost >= BUKLOD_MIN_COST_COVERAGE ? 'covered' as const : 'below-target' as const,
    ratio: net / cost, surplusPhp };
}

/** Partial finance-settlement coverage only, not proof of all-provider business economics. */
export function assessRecordedSettlementCoverage(settlement: {
  status?: unknown; finalized_at?: unknown; buklod_retained_php?: unknown;
  tax_reserve_php?: unknown; operating_cost_php?: unknown;
} | null | undefined) {
  const retained = money(settlement?.buklod_retained_php), tax = money(settlement?.tax_reserve_php);
  const finalized = settlement?.status === 'FINALIZED' &&
    typeof settlement.finalized_at === 'string' && Number.isFinite(Date.parse(settlement.finalized_at));
  if (!finalized || retained === null || tax === null || tax > retained) {
    return assessOperatingCostCoverage(null, null, false);
  }
  return assessOperatingCostCoverage((retained - tax) / 100, settlement?.operating_cost_php, true);
}

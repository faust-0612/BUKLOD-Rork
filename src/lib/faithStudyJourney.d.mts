import type { SaliksikInvestigation, SaliksikResearchMethod } from './saliksikClient';

export const SALIKSIK_STARTER_QUESTIONS: ReadonlyArray<Readonly<{
  question: string;
  reference: string;
  method: SaliksikResearchMethod;
}>>;
export type SaliksikLearningPath = {
  id: string;
  title: string;
  canonical: boolean;
  entries: SaliksikInvestigation[];
  done: number;
  next?: SaliksikInvestigation;
  masterReady: boolean;
  unlocked: boolean;
};
export function buildSaliksikLearningPaths(catalog: SaliksikInvestigation[]): SaliksikLearningPath[];
export function abakaContinuationState(value: {
  completed: boolean; hasMore: boolean; loading: boolean; online: boolean;
  checked: boolean; failed: boolean;
}): 'offline'|'loading'|'unconfirmed'|'more'|'caught_up'|'available';
export function abakaPublishedCursor(after?: { id: string; publishedAt?: string }): string | null;
export function shouldRefreshAbakaCatalog(
  state: ReturnType<typeof abakaContinuationState>, lastCheck: number, now: number
): boolean;

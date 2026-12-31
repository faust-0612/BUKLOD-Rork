/** Local-only Public Wall discovery. Input rows must come from the already
 * authorized feed for the active account/location: this does not grant access. */
export const WALL_VISIBLE_AGE_MS = 168 * 60 * 60 * 1000;
export const WALL_DISCOVERY_LIMIT = 50;
const SEEN_LIMIT = 100;
export type WallDiscoveryRow = {
  id?: unknown; user_id?: unknown; created_at?: unknown; body?: unknown;
  author_only?: unknown; deleted_at?: unknown; is_hidden?: unknown;
  total_reactions?: unknown; reaction_counts?: unknown; comment_count?: unknown;
};
export function isWallRowLocallyVisible(row: WallDiscoveryRow, viewerId: string, revoked: ReadonlySet<string>, now = Date.now()): boolean {
  const id = String(row?.id ?? '');
  const created = Date.parse(String(row?.created_at ?? ''));
  const owner = !!viewerId && String(row?.user_id ?? '') === viewerId;
  return !!viewerId && !!id && Number.isFinite(created) &&
    created > now - WALL_VISIBLE_AGE_MS && !row.deleted_at && row.is_hidden !== true &&
    (owner || (!row.author_only && !revoked.has(id)));
}
export function visibleWallRows<T extends WallDiscoveryRow>(rows: T[], viewerId: string, revoked: ReadonlySet<string>, now = Date.now()): T[] {
  return rows.filter(row => isWallRowLocallyVisible(row, viewerId, revoked, now));
}
/** A fixed-size, per-key LRU layer above the existing persistent Wall cache. */
export function createBoundedWallMemory<T>(maxKeys = 8, maxRows = WALL_DISCOVERY_LIMIT) {
  const entries = new Map<string, T[]>();
  return {
    get(key: string): T[] | undefined {
      const value = entries.get(key);
      if (value) { entries.delete(key); entries.set(key, value); }
      return value;
    },
    set(key: string, value: T[]) {
      entries.delete(key);
      entries.set(key, value.slice(0, maxRows));
      while (entries.size > maxKeys) {
        const first = entries.keys().next().value;
        if (first === undefined) break;
        entries.delete(first);
      }
    },
    get size() { return entries.size; },
  };
}
function count(value: unknown, maximum: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(n, maximum)) : 0;
}
/** Relative popularity of the loaded bounded candidate pool, not a global
 * popularity claim. Uses the feed's existing aggregate signals only. */
export function rankLocalTrendingWallRows<T extends WallDiscoveryRow>(rows: T[], now = Date.now()): T[] {
  const scored = rows.slice(0, WALL_DISCOVERY_LIMIT).map(row => {
    const counts = row.reaction_counts && typeof row.reaction_counts === 'object'
      ? Object.values(row.reaction_counts).slice(0, 20).reduce<number>((sum, value) => sum + count(value, 250), 0) : 0;
    const reactions = count(row.total_reactions ?? counts, 250);
    const comments = count(row.comment_count, 100);
    const created = Date.parse(String(row.created_at ?? '')) || 0;
    const hours = Math.max(0, (now - created) / 3600000);
    const score = (1 + Math.log1p(reactions + 2 * comments)) * Math.exp(-hours / 72);
    return { row, score, created };
  });
  scored.sort((a, b) => b.score - a.score || b.created - a.created ||
    String(a.row.id).localeCompare(String(b.row.id)));
  return scored.map(item => item.row);
}
/** Keep discovery novelty only for the current account/location/feed context. */
export function rememberWallSeen(seen: Set<string>, ids: readonly string[]): void {
  for (const id of ids) {
    if (!id) continue;
    seen.delete(id);
    seen.add(id);
  }
  while (seen.size > SEEN_LIMIT) {
    const first = seen.values().next().value;
    if (first === undefined) break;
    seen.delete(first);
  }
}
/** No IO, media, or fetching; returns one unseen text-bearing authorized row. */
export function chooseWallSurprise<T extends WallDiscoveryRow>(rows: T[], seen: ReadonlySet<string>, random = Math.random): T | null {
  const eligible = rows.slice(0, WALL_DISCOVERY_LIMIT).filter(row =>
    !!String(row.body ?? '').trim() && !seen.has(String(row.id ?? '')));
  if (!eligible.length) return null;
  const n = random();
  const index = Number.isFinite(n) ? Math.max(0, Math.min(eligible.length - 1, Math.floor(n * eligible.length))) : 0;
  return eligible[index] ?? null;
}

export const WALL_PLAYFUL_STARTERS = [
  { label: 'Hot Take', text: 'Hot take: Alin ang ordinaryong bagay na masarap pag-usapan pero laging may magkaibang sagot?' },
  { label: 'Bugtong', text: 'May bugtong ako! Hulaan ninyo: ' },
  { label: 'Story Twist', text: 'Ituloy ang kuwento: Isang araw, biglang may kumatok sa pinto…' },
  { label: 'Tulong-Kapwa', text: 'Tulong-Kapwa: May simpleng tip o tulong ba tayong maibabahagi ngayon?' },
] as const;

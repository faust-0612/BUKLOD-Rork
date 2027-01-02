/** Local-only Public Wall discovery. Input rows must come from the already
 * authorized feed for the active account/location: this does not grant access. */
export const WALL_VISIBLE_AGE_MS = 168 * 60 * 60 * 1000;
export const WALL_DISCOVERY_LIMIT = 50;
const SEEN_LIMIT = 100;
export type WallDiscoveryRow = {
  id?: unknown; user_id?: unknown; created_at?: unknown; body?: unknown;
  author_only?: unknown; deleted_at?: unknown; is_hidden?: unknown; expires_at?: unknown; moderation_state?:unknown;
  total_reactions?: unknown; reaction_counts?: unknown; comment_count?: unknown;
};
export function isWallRowLocallyVisible(row: WallDiscoveryRow, viewerId: string, revoked: ReadonlySet<string>, now = Date.now()): boolean {
  const id = String(row?.id ?? '');
  const created = Date.parse(String(row?.created_at ?? ''));
  const owner = !!viewerId && String(row?.user_id ?? '') === viewerId;
  return !!viewerId && !!id && Number.isFinite(created) &&
    created <= now + 60_000 && created > now - WALL_VISIBLE_AGE_MS && !row.deleted_at && row.is_hidden !== true &&
    (!row.expires_at || Date.parse(String(row.expires_at))>now) && row.moderation_state!=='blocked' &&
    !revoked.has(id) && (owner || !row.author_only);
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
    // A row lost from an authoritative refresh may also appear in another tab.
    // Evict only the cached copies. Authorization still comes from the server.
    reconcile(key:string, rows:T[], identify:(row:T)=>string) {
      const missing=new Set((entries.get(key)??[]).map(identify));
      for(const row of rows)missing.delete(identify(row));
      if(missing.size)for(const [id,items] of entries){
        entries.set(id,items.filter(row=>!missing.has(identify(row))));
      }
    },
    clear() { entries.clear(); },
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
  { label: 'Hot Take', text: 'Hot take: Mas masarap ba talaga ang spaghetti kinabukasan? 🍝' },
  { label: 'Bugtong', text: 'May bugtong ako! Hulaan ninyo: ' },
  { label: 'Story Twist', text: 'Ituloy ang kuwento: Isang araw, biglang may kumatok sa pinto…' },
  { label: 'Joke', text: 'Dugtong sa biro: Bakit kaya laging late ang orasan? ' },
  { label: 'Wordplay', text: 'Dugtong-tugma! Simula ako: Isang umagang maulan, ' },
  { label: 'Question', text: 'Kung may extra kang isang oras ngayong araw, ano ang gagawin mo?' },
  { label: 'Challenge', text: 'Isang salita lang: ilarawan ang Lunes mo!' },
  { label: 'Salamat', text: 'Maliit na bagay na ipinagpapasalamat ko ngayon: ' },
  { label: 'Tulong-Kapwa', text: 'Tulong-Kapwa: May simpleng tip o tulong ba tayong maibabahagi ngayon?' },
] as const;

export type WallStarter = (typeof WALL_PLAYFUL_STARTERS)[number];

// Only a chip inserts a starter object. Typed, imported and recovered text
// stays a string, even when it exactly matches a starter (including spaces).
export function wallStarterNeedsConfirmation(text: string | WallStarter, hasMedia: boolean, mentionCount: number) {
  return hasMedia || mentionCount > 0 || (typeof text === 'string' && text.length > 0);
}

/** Today's Best uses the current Philippine calendar day and only public
 * engagement signals which arrived with the authorized feed. */
export function wallHighlights<T extends WallDiscoveryRow & {audience?:string}>(rows:T[],now=Date.now()) {
  const day=(ms:number)=>Math.floor((ms+8*3600000)/86400000);
  const today = rows.slice(0,WALL_DISCOVERY_LIMIT).filter(r=>r.audience==='public' && !r.author_only &&
    day(Date.parse(String(r.created_at)))===day(now) && !!String(r.body??'').trim());
  const used = new Set<string>();
  const picks:{label:string;row:T}[]=[];
  for (const [label,keys] of [['Funniest',['haha']],['Most discussed',['comment_count']],
      ['Most loved',['love','with_you']],['Meaningful',['amen','praying','care']]] as const) {
    let best:T|undefined;
    let score=0;
    for(const row of today) {
      if(used.has(String(row.id)))continue;
      const stats = row.reaction_counts as Record<string,number>|undefined;
      const current=keys.reduce<number>((sum,k)=>sum+count(k==='comment_count'?row.comment_count:stats?.[k],500),0);
      if(current>score){ score=current; best=row; }
    }
    if(best){used.add(String(best.id));picks.push({label,row:best});}
  }
  const comments=today.reduce((sum,row)=>sum+count(row.comment_count,500),0);
  const publicAuthors = new Set(today.map(r=>r.user_id).filter(Boolean));
  const milestone=publicAuthors.size>=5 && comments>=10 ? Math.floor(comments/10)*10 : 0;
  return {picks,milestone};
}
export function applyWallChoice<T extends {my_reaction?:string|null;reaction_counts?:Record<string,number>|null;total_reactions?:number}>(row:T,desired:string|null):T {
  const previous=row.my_reaction??null;
  if(previous===desired)return row;
  const counts={...(row.reaction_counts??{})};
  if(previous)counts[previous]=Math.max(0,Number(counts[previous]??0)-1);
  if(desired)counts[desired]=Number(counts[desired]??0)+1;
  return {...row,my_reaction:desired,reaction_counts:counts,total_reactions:Object.values(counts).reduce((sum,v)=>sum+Number(v),0)};
}

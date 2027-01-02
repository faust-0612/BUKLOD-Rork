import { supabase } from '@/lib/supabase';
import { getOfflineCache, setOfflineCache, removeOfflineCache } from '@/lib/offlineCache';
import { communityFeedCacheKey } from '@/lib/buklodOfflineSync';
import { classifyNetworkQuality } from '@/lib/buklodNetworkQuality';
import { visibleWallRows, WALL_DISCOVERY_LIMIT } from '@/lib/communityWallEntertainment';

// Only the signed-in account's public, already-authorized rows. Never persist a
// signed download URL, bearer token, unbounded body or a speculative image.
type FeedPage = { key: string; savedAt: number; rows: any[] };
const PAGES = 'wall-public-pages:v2';
const LEASE = 6 * 60 * 60 * 1_000;
const FRESH = 30 * 60 * 1_000;
const flights = new Map<string, Promise<boolean>>();
const writes = new Map<string, Promise<void>>();
let revision = 0;
export function wallCacheRevision() { return revision; }

function serialize(owner: string, run: () => Promise<void>) {
  const task = (writes.get(owner) ?? Promise.resolve()).catch(() => undefined).then(run);
  writes.set(owner, task);
  void task.catch(() => undefined).then(() => { if (writes.get(owner) === task) writes.delete(owner); });
  return task;
}

async function pages(owner: string) {
  const cache = await getOfflineCache<FeedPage[]>(PAGES, { userId: owner });
  const now = Date.now();
  return Array.isArray(cache?.data) ? cache.data.filter(page =>
    typeof page?.key === 'string' && page.key.startsWith('community_feed:' + owner + ':') &&
    Array.isArray(page.rows) && page.savedAt <= now && now - page.savedAt < LEASE) : [];
}

export async function readWallPage(owner: string, key: string) {
  const observed = revision;
  await writes.get(owner)?.catch(() => undefined);
  const page = (await pages(owner)).find(p => p.key === key);
  return page && observed === revision ? visibleWallRows(page.rows, owner, new Set()) : [];
}

export function cacheWallPage(owner: string, key: string, rows: any[], observed = revision) {
  if (!owner || key.length>512 || !key.startsWith('community_feed:' + owner + ':')) return Promise.resolve();
  return serialize(owner, async () => {
    const old = await pages(owner);
    if (revision !== observed) return;
    const safe = visibleWallRows(rows, owner, new Set()).filter(row =>
      row.audience === 'public' && !row.author_only && !row.scope_id).slice(0, WALL_DISCOVERY_LIMIT);
    const compact = JSON.parse(JSON.stringify(safe, (field, value) =>
      /(?:_url|_uri|token)$/i.test(field) ? undefined : value));
    const missing=new Set(old.find(p=>p.key===key)?.rows.map(row=>row.id)??[]);
    for(const row of compact)missing.delete(row.id);
    const remaining=old.filter(p=>p.key!==key).map(p=>({...p,rows:p.rows.filter(row=>!missing.has(row.id))}));
    const next = [{ key, rows: compact, savedAt: Date.now() }, ...remaining].slice(0, 6);
    // Bound even a worst-case page of long multilingual text below a native row.
    while (next.length && JSON.stringify(next).length > 340_000) {
      if (next.length > 1 || !next[0].rows.length) next.pop();
      else next[0].rows.pop();
    }
    await setOfflineCache(PAGES, next, { userId: owner, ttlMs: LEASE });
  });
}

export function invalidateWallPages(owner: string) {
  revision++;
  return serialize(owner, () => removeOfflineCache(PAGES, owner));
}

/** Single, capped bootstrap. Skip if a real foreground page is already fresh.
 * The normal feed pager owns subsequent cursors and all media hydration. */
export function warmCommunityWall(ownerId: string): Promise<boolean> {
  if (!ownerId || classifyNetworkQuality() !== 'normal') return Promise.resolve(false);
  const active = flights.get(ownerId);
  if (active) return active;
  const work = async () => {
    const key = communityFeedCacheKey(ownerId, null) + ':mode:for_you';
    const observed = revision;
    const existing = (await pages(ownerId)).find(p => p.key === key);
    if (existing && Date.now() - existing.savedAt < FRESH) {
      return visibleWallRows(existing.rows, ownerId, new Set()).length > 0;
    }
    const current = async () => (await supabase.auth.getSession()).data.session?.user.id === ownerId;
    if (!await current() || observed !== revision) return false;
    const abort = new AbortController();
    const deadline = setTimeout(() => abort.abort(), 6000);
    const start = Date.now();
    try {
      const {data, error} = await (supabase as any).rpc('get_buklod_public_community_feed_v7_page', {
        p_location_scope_id: null, p_mode: 'for_you', p_limit: 6, p_offset: 0,
      }).select('id,user_id,author_name,audience,body,category,created_at,reaction_counts,comment_count,total_reactions,is_following_author')
        .abortSignal(abort.signal);
      if (observed !== revision || !await current()) return false;
      if (error?.code === '42501') await invalidateWallPages(ownerId);
      if (error || !Array.isArray(data)) return false;
      const fresh = (await pages(ownerId)).find(page => page.key === key && page.savedAt >= start);
      if (fresh) return fresh.rows.length > 0;
      const rows = visibleWallRows(data,ownerId,new Set()).filter(row => row.audience === 'public').slice(0,6);
      await cacheWallPage(ownerId, key, rows, observed);
      return rows.length > 0 && observed === revision;
    } finally { clearTimeout(deadline); }
  };
  const request = work().catch(() => false).finally(() => flights.delete(ownerId));
  flights.set(ownerId, request);
  return request;
}

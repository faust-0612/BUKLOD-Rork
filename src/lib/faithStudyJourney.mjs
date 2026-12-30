// Pure presentation helpers. Only canonical server receipts determine completion.
export const SALIKSIK_STARTER_QUESTIONS = Object.freeze([
  Object.freeze({
    question: 'Ano ang itinuturo ng Juan 1:1–14 tungkol sa Salita at sa buhay?',
    reference: 'John 1:1-14',
    method: 'exegetical',
  }),
  Object.freeze({
    question: 'Paano inilalarawan ng Lucas 10:25–37 ang pagmamahal sa kapwa?',
    reference: 'Luke 10:25-37',
    method: 'practical',
  }),
  Object.freeze({
    question: 'Ano ang itinuturo ng Roma 12:9–18 tungkol sa pakikitungo sa ibang tao?',
    reference: 'Romans 12:9-18',
    method: 'practical',
  }),
]);

/** Preserve the server's published sequence within each research collection. */
export function buildSaliksikLearningPaths(catalog) {
  const groups = new Map();
  for (const item of catalog) {
    const group = groups.get(item.collection_id) ?? [];
    group.push(item);
    groups.set(item.collection_id, group);
  }
  return Array.from(groups, ([id, entries]) => {
    const objective = entries.filter(item => item.tier !== 'master');
    const master = entries.find(item => item.tier === 'master');
    const masterReady = objective.length === 8 && objective.every(item => item.completed === true)
      && entries.length === 9 && Boolean(master) && new Set(entries.map(item => item.id)).size === 9;
    const next = objective.find(item => item.completed !== true) ??
      (masterReady && master?.completed !== true ? master : undefined);
    return {
      id,
      title: entries[0]?.collection_title ?? 'SALIKSIK',
      canonical: entries[0]?.source_mode === 'CANONICAL_BIBLE_CORPUS',
      entries,
      done: entries.filter(item => item.completed === true).length,
      next,
      masterReady,
      // Display hint only. The server separately rechecks manuscript entitlement.
      unlocked: masterReady && master?.completed === true,
    };
  });
}

/** An empty/error/offline page is never proof that all published lessons are finished. */
export function abakaContinuationState({ completed, hasMore, loading, online, checked, failed }) {
  if (!online) return 'offline';
  if (loading) return 'loading';
  if (failed || !checked) return 'unconfirmed';
  if (hasMore) return 'more';
  return completed ? 'caught_up' : 'available';
}

/** Stable PostgREST keyset for published rows; reject corrupted cached cursors. */
export function abakaPublishedCursor(after) {
  const stamp = after?.publishedAt;
  if (typeof stamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T[0-9:.+Z-]+$/.test(stamp)
      || !Number.isFinite(Date.parse(stamp)) || !/^doctrine-[0-9]{4,}$/.test(after.id)) {
    return null;
  }
  return `published_at.gt.${stamp},and(published_at.eq.${stamp},lesson_id.gt.${after.id})`;
}

export function shouldRefreshAbakaCatalog(state, lastCheck, now) {
  return state === 'caught_up' && now - lastCheck >= 30 * 60 * 1000;
}

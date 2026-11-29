/** The existing authenticated Connect RPC is the only discovery source. */
export type SuggestedProfile = { userId: string; name: string; avatar: string | null };
export function selectSuggestedProfiles(raw: unknown, viewer: string, followed: readonly string[], limit = 12): SuggestedProfile[] {
  if (!viewer || !Array.isArray(raw)) return [];
  const seen = new Set([viewer, ...followed]);
  const out: SuggestedProfile[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const id = typeof row.user_id === 'string' ? row.user_id.trim() : '';
    const name = typeof row.full_name === 'string' ? row.full_name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const avatar = typeof row.avatar_url === 'string' && row.avatar_url.trim() ? row.avatar_url.trim() : null;
    out.push({userId:id,name,avatar});
    if (out.length >= Math.max(1, Math.min(12, limit))) break;
  }
  return out;
}

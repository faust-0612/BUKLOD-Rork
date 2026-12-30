type Media = { kind: string; placement: number; path: string };
type Result = { key: string; url?: string; error?: string };
type Bucket = {
  createSignedUrls(paths: string[], seconds: number): Promise<{ data: { path: string | null; signedUrl?: string | null; error?: string | null }[] | null; error: { message: string } | null }>;
  createSignedUrl(path: string, seconds: number): Promise<{ data: { signedUrl?: string | null } | null; error: { message: string } | null }>;
};

/** One authorized Storage request for a chapter, with legacy per-path fallback.
 * No persistent signed-URL cache, public URL, or cross-account sharing. */
export async function signKlMedia(items: Media[], bucket: Bucket): Promise<Result[]> {
  const paths = [...new Set(items.map(item => item.path).filter(Boolean))];
  if (!paths.length) return [];
  const found = new Map<string, { url?: string; error?: string }>();
  try {
    const batch = await bucket.createSignedUrls(paths, 3600);
    if (!batch.error && Array.isArray(batch.data)) {
      for (const row of batch.data) {
        if (!row.path || !paths.includes(row.path)) continue;
        found.set(row.path, { url: row.signedUrl ?? undefined, error: row.error ?? undefined });
      }
    }
  } catch { /* Fall back to the previous Storage API path. */ }
  await Promise.all(paths.filter(path => !found.has(path)).map(async path => {
    try {
      const result = await bucket.createSignedUrl(path, 3600);
      found.set(path, { url: result.data?.signedUrl ?? undefined, error: result.error?.message });
    } catch (cause) {
      found.set(path, { error: cause instanceof Error ? cause.message : 'Private media unavailable' });
    }
  }));
  return items.map(item => ({
    key: item.kind + ':' + item.placement,
    ...(found.get(item.path) ?? { error: 'Media path unavailable' }),
  }));
}

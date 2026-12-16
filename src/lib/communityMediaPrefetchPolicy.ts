/**
 * Free-first: skip speculative Wall photo signing and downloads on every
 * platform. Mounted photo tiles retain their own authenticated URL recovery
 * and cache behavior; this policy does not suppress visible media or ads.
 */
export function allowBackgroundCommunityPhotoPrefetch(
  _platform: string,
  _quality: 'normal' | 'degraded' | 'offline',
): boolean {
  return false;
}

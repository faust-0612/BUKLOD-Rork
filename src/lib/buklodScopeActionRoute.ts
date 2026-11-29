/** Only known exact-scope workflows; no arbitrary routes or scope guessing. */
export function scopeJoinRequestTarget(scopeId: string, scopeType: string) {
  const id = scopeId.trim();
  const type = scopeType.trim().toUpperCase();
  if (!id) return null;
  const encoded = encodeURIComponent(id);
  if (type === 'CLUSTER') return {path: '/clusters/join-requests?cluster=' + encoded, scopeId: id};
  if (['ORGANIZATION','SUB_ORGANIZATION','SUBORGANIZATION'].includes(type)) {
    return {path: '/organizations/join-requests?organization=' + encoded, scopeId: id};
  }
  return null;
}

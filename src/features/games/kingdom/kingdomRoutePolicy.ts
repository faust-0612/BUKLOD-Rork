/** Exact Kingdom route allowlist. This is navigation only, never reward authorization. */
export function isGenesisKingdomRoute(pathname: string, stationIds: readonly string[]): boolean {
  const path = pathname.replace(/\/+$/, '');
  if (path === '/games' || path === '/games/practice' || path === '/games/legacy' || path === '/games/rewards' || path === '/games/genesis-collection') return true;
  return stationIds.some(id => path === '/games/' + id);
}

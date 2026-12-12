/** Local, bounded navigation diagnostics; never contains account or content data. */
type DashboardSample = { route: string; elapsedMs: number; outcome: 'route-frame' | 'timeout' };
const samples: DashboardSample[] = [];
let pending: { route: string; started: number; id: number } | null = null;
let serial = 0;
const clock = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
export function beginDashboardNavigation(route: string) {
  pending = { route, started: clock(), id: ++serial };
  return pending.id;
}
export function currentDashboardNavigation(route: string) {
  return pending?.route === route ? pending.id : null;
}
export function finishDashboardNavigation(id: number, outcome: DashboardSample['outcome']) {
  if (!pending || pending.id !== id) return false;
  samples.push({ route: pending.route, elapsedMs: Math.max(0, clock() - pending.started), outcome });
  if (samples.length > 64) samples.shift();
  pending = null;
  return true;
}
export function readDashboardNavigationSamples() { return samples.map(sample => ({ ...sample })); }

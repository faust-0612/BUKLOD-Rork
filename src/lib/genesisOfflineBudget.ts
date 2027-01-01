/** Staggered, foreground-only hydration. Each job reserves its worst case reads
 * before running. A completed job has already persisted the named read model. */
export type OfflinePreparation = {
  name: string;
  requests: number;
  prepare: () => Promise<boolean>;
  ready: () => Promise<boolean>;
};
export type OfflineCheckpoint = { version: 1; checked: Record<string, number> };
const MAX_AGE = 6 * 3600000;
const MAX_JOBS = 10;
export async function prepareOfflineContent(
  tasks: OfflinePreparation[],
  previous: OfflineCheckpoint | null,
  current: () => boolean,
  save: (value: OfflineCheckpoint) => Promise<void>,
  delay: () => Promise<void>,
  now = Date.now(),
) {
  const checked: Record<string, number> = {};
  const active = tasks.slice(0, MAX_JOBS);
  for (const item of active) {
    const at = previous?.version === 1 ? previous.checked?.[item.name] : undefined;
    if (Number.isFinite(at) && at! <= now && now - at! < MAX_AGE) checked[item.name] = at!;
  }
  let remaining = 22;
  for (const item of active) {
    if (!current()) break;
    if (item.requests > remaining || item.requests < 1) continue;
    try {
      if (checked[item.name] && await item.ready()) continue;
      await delay();
      if (!current()) break;
      remaining -= item.requests;
      if (await item.prepare() && current() && await item.ready() && current()) {
        checked[item.name] = now;
        await save({ version: 1, checked: { ...checked } });
      }
    } catch { /* Unavailable content remains unconfirmed and can be retried next foreground. */ }
  }
  return { checked, reserved: 22 - remaining };
}

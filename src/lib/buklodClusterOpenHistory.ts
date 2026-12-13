type ClusterOpen = { count: number; lastOpenedAt: number };
export type ClusterOpenHistory = Record<string, ClusterOpen>;

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export function rankOpenedClusters<T extends { scope_id: string }>(
  clusters: T[],
  history: ClusterOpenHistory
): T[] {
  return [...clusters].sort((left, right) => {
    const a = history[left.scope_id];
    const b = history[right.scope_id];
    return (b?.count ?? 0) - (a?.count ?? 0)
      || (b?.lastOpenedAt ?? 0) - (a?.lastOpenedAt ?? 0);
  });
}

export function createClusterOpenHistory(storage: Storage) {
  const writes = new Map<string, Promise<ClusterOpenHistory>>();

  async function read(owner: string): Promise<ClusterOpenHistory> {
    const history: ClusterOpenHistory = Object.create(null);
    const raw = await storage.getItem('buklod:cluster-opens:v1:' + owner);
    if (!raw) return history;

    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return history;
      for (const [id, value] of Object.entries<ClusterOpen>(parsed)) {
        if (value && Number.isSafeInteger(value.count) && value.count > 0
          && Number.isFinite(value.lastOpenedAt) && value.lastOpenedAt > 0) {
          history[id] = value;
        }
      }
    } catch {
      // Recover from invalid local JSON on the next open.
    }
    return history;
  }

  function load(owner: string) {
    return writes.get(owner) ?? read(owner);
  }

  function record(owner: string, id: string) {
    const openedAt = Date.now();
    const previous = writes.get(owner);
    const pending = (async () => {
      await previous?.catch(() => {});
      const history = await read(owner);
      history[id] = { count: (history[id]?.count ?? 0) + 1, lastOpenedAt: openedAt };
      await storage.setItem('buklod:cluster-opens:v1:' + owner, JSON.stringify(history));
      return history;
    })().finally(() => {
      if (writes.get(owner) === pending) writes.delete(owner);
    });
    writes.set(owner, pending);
    return pending;
  }

  return { load, record };
}

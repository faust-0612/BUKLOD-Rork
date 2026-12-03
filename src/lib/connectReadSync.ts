import { notifyConnectInboxChanged } from './connectInboxSignal';

/** A lightweight, in-memory hint after the server confirms a read cursor.
 * Never clears counts optimistically or crosses signed-in accounts. */
type Listener = (profileId: string) => void;
const listeners = new Set<Listener>();

export function subscribeConnectRead(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyConnectRead(profileId: string): void {
  if (!profileId) return;
  // Advance the inbox revision even if the inbox is currently unmounted.
  // Its existing listener invalidates stale snapshots and refreshes on focus.
  notifyConnectInboxChanged(profileId);
  for (const listener of listeners) listener(profileId);
}

import AsyncStorage from '@react-native-async-storage/async-storage';
export type InboxFilter = 'all' | 'unread' | 'archived';
export type InboxPreference = { pinned?: boolean; archivedAtActivity?: number };
export type InboxPreferences = Record<string, InboxPreference>;
type Activity = { last_message_at: string | null; unread_count: number };
const MAX_PREFS = 500;
const tails = new Map<string, Promise<unknown>>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validKey = (key: string) => /^(direct|scope):/.test(key) && UUID.test(key.split(':')[1] ?? '') && key.split(':').length === 2;
const storageKey = (userId: string) => {
  if (!UUID.test(userId)) throw new Error('Invalid account identity.');
  return '@buklod/connect-inbox-preferences/v1/' + userId;
};
function activity(row: Activity): number { const n = Date.parse(row.last_message_at ?? ''); return Number.isFinite(n) ? n : 0; }
export function isInboxArchived(row: Activity, pref?: InboxPreference) {
  return typeof pref?.archivedAtActivity === 'number' && activity(row) <= pref.archivedAtActivity;
}
export function organizeConnectInbox<T extends Activity>(rows: readonly T[], keyFor: (row: T) => string, preferences: InboxPreferences, filter: InboxFilter, searching: boolean): T[] {
  const filtered = rows.filter(row => {
    const archived = isInboxArchived(row, preferences[keyFor(row)]);
    if (filter === 'archived') return archived;
    if (filter === 'unread') return !archived && Number(row.unread_count) > 0;
    return searching || !archived;
  });
  // Preserve latest-first ordering within pinned and ordinary groups.
  return filtered.map((row,index)=>({row,index})).sort((a,b)=>Number(!!preferences[keyFor(b.row)]?.pinned && !isInboxArchived(b.row, preferences[keyFor(b.row)]))-Number(!!preferences[keyFor(a.row)]?.pinned && !isInboxArchived(a.row, preferences[keyFor(a.row)])) || a.index-b.index).map(x=>x.row);
}
export async function loadConnectInboxPreferences(userId: string): Promise<InboxPreferences> {
  const raw = await AsyncStorage.getItem(storageKey(userId));
  if (!raw) return {};
  const input = JSON.parse(raw);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Conversation preferences are invalid.');
  const result: InboxPreferences = {};
  for(const [key, value] of Object.entries(input).slice(0, MAX_PREFS)) {
    if (!validKey(key) || !value || typeof value !== 'object') continue;
    const p = value as InboxPreference;
    const pref: InboxPreference = {};
    if (p.pinned === true) pref.pinned = true;
    if (typeof p.archivedAtActivity === 'number' && Number.isFinite(p.archivedAtActivity) && p.archivedAtActivity >= 0) pref.archivedAtActivity = p.archivedAtActivity;
    if (pref.pinned || pref.archivedAtActivity !== undefined) result[key] = pref;
  }
  return result;
}
export function updateConnectInboxPreference(userId: string, key: string, action: 'pin' | 'unpin' | 'archive' | 'restore', row: Activity): Promise<InboxPreferences> {
  const storeKey = storageKey(userId);
  if (!validKey(key)) return Promise.reject(new Error('Invalid conversation.'));
  const result = (tails.get(storeKey) ?? Promise.resolve()).catch(()=>undefined).then(async()=>{
    const prefs = await loadConnectInboxPreferences(userId);
    const next = {...prefs[key]};
    if (action === 'pin') { next.pinned = true; delete next.archivedAtActivity; }
    else if (action === 'unpin') delete next.pinned;
    else if (action === 'archive') { next.archivedAtActivity = activity(row); delete next.pinned; }
    else delete next.archivedAtActivity;
    if (next.pinned || next.archivedAtActivity !== undefined) prefs[key] = next; else delete prefs[key];
    if (Object.keys(prefs).length > MAX_PREFS) throw new Error('Conversation preference limit reached.');
    await AsyncStorage.setItem(storeKey, JSON.stringify(prefs));
    return prefs;
  });
  tails.set(storeKey,result);
  void result.then(()=>{if(tails.get(storeKey)===result)tails.delete(storeKey);},()=>{if(tails.get(storeKey)===result)tails.delete(storeKey);});
  return result;
}

/** Ads count organic conversation rows only, never ads or search/request results. */
export const CONNECT_INBOX_AD_INTERVAL = 5;
export type ConnectInboxAdRow = { id: string; __connectInboxAd: true };
export function isConnectInboxAdRow(item: unknown): item is ConnectInboxAdRow {
  return !!item && typeof item === 'object' && (item as ConnectInboxAdRow).__connectInboxAd === true;
}
export function buildConnectInboxAdRows<T>(items: readonly T[], options: { enabled: boolean; namespace: string }): Array<T | ConnectInboxAdRow> {
  if (!options.enabled) return [...items];
  const rows: Array<T | ConnectInboxAdRow> = [];
  items.forEach((item, index) => {
    rows.push(item);
    if ((index + 1) % CONNECT_INBOX_AD_INTERVAL === 0) {
      rows.push({ id: `connect_${options.namespace}_inline_${index + 1}`, __connectInboxAd: true });
    }
  });
  return rows;
}

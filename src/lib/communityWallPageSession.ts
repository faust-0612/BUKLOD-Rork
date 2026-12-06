/** Server-consumed offset, independent of rendered/deduplicated rows.
 * A refresh may supersede an append; stale completions cannot advance a new feed.
 */
export type WallPageToken = { identity: string; offset: number; append: boolean };
export type WallPageSession = { identity: string; nextOffset: number; ready: boolean; hasMore: boolean; active: WallPageToken | null; fairSession?: string; fairUnavailable?: boolean };
export function createWallPageSession(): WallPageSession {
  return { identity: '', nextOffset: 0, ready: false, hasMore: true, active: null, fairSession: undefined, fairUnavailable: false };
}
export function beginWallPage(session: WallPageSession, identity: string, append: boolean): WallPageToken | null {
  if (session.identity !== identity) {
    if (append) return null;
    Object.assign(session, createWallPageSession(), { identity });
  }
  if (append && (session.active || !session.ready || !session.hasMore)) return null;
  const token = { identity, offset: append ? session.nextOffset : 0, append };
  session.active = token;
  return token;
}
export function commitWallPage(session: WallPageSession, token: WallPageToken, received: number, limit: number, fair?: {sessionId: string; nextOffset: number; hasMore: boolean}): boolean {
  if (session.active !== token || session.identity !== token.identity) return false;
  if (fair && (!fair.sessionId || !Number.isInteger(fair.nextOffset) || fair.nextOffset < token.offset || (fair.hasMore && fair.nextOffset <= token.offset))) return false;
  session.nextOffset = fair ? fair.nextOffset : token.offset + Math.max(0, received);
  session.ready = true;
  session.hasMore = fair ? fair.hasMore : received >= limit;
  session.fairSession = fair?.sessionId;
  return true;
}
export function finishWallPage(session: WallPageSession, token: WallPageToken): void {
  if (session.active === token) session.active = null;
}

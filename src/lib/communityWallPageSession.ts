/** Server-consumed offset, independent of rendered/deduplicated rows.
 * A refresh may supersede an append; stale completions cannot advance a new feed.
 */
export type WallPageToken = { identity: string; offset: number; append: boolean };
export type WallChronologicalCursor = { createdAt: string; id: string };
export type WallChronologicalPage = { cursor: WallChronologicalCursor | null; hasMore: boolean };
export type WallPageSession = { identity: string; nextOffset: number; ready: boolean; hasMore: boolean; active: WallPageToken | null; fairSession?: string; fairUnavailable?: boolean; chronoCursor?: WallChronologicalCursor | null; chronoUnavailable?: boolean };
export function createWallPageSession(): WallPageSession {
  return { identity: '', nextOffset: 0, ready: false, hasMore: true, active: null, fairSession: undefined, fairUnavailable: false, chronoCursor: undefined, chronoUnavailable: false };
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
export function commitWallPage(session: WallPageSession, token: WallPageToken, received: number, limit: number, fair?: {sessionId: string; nextOffset: number; hasMore: boolean}, chronological?: WallChronologicalPage): boolean {
  if (session.active !== token || session.identity !== token.identity) return false;
  if (fair && (!fair.sessionId || !Number.isInteger(fair.nextOffset) || fair.nextOffset < token.offset || (fair.hasMore && fair.nextOffset <= token.offset))) return false;
  if (chronological && (fair || (chronological.hasMore && !chronological.cursor) ||
    (token.append && chronological.cursor && chronological.cursor.id === session.chronoCursor?.id))) return false;
  session.chronoCursor = chronological?.cursor;
  session.nextOffset = fair ? fair.nextOffset : token.offset + Math.max(0, received);
  session.ready = true;
  session.hasMore = fair ? fair.hasMore : chronological ? chronological.hasMore : received >= limit;
  session.fairSession = fair?.sessionId;
  return true;
}
export function finishWallPage(session: WallPageSession, token: WallPageToken): void {
  if (session.active === token) session.active = null;
}

/** Keep the original database timestamp so microsecond ordering is not lost. */
export function chronologicalWallPage(rows: unknown, limit: number): WallChronologicalPage | null {
  if (!Array.isArray(rows) || rows.length > limit || limit < 1) return null;
  if (rows.length === 0) return { cursor: null, hasMore: false };
  const last = rows[rows.length - 1];
  if (!last || typeof last.created_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(last.created_at) ||
      !Number.isFinite(Date.parse(last.created_at)) || typeof last.id !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(last.id)) return null;
  return { cursor: {createdAt: last.created_at, id: last.id}, hasMore: rows.length === limit };
}

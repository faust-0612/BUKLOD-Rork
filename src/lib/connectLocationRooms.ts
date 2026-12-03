type LocationRoom = { geo_level: string | null; scope_type: string };
/** Preserve the existing order inside a geographic level, not across levels. */
export function sortConnectLocationRooms<T extends LocationRoom>(rooms: readonly T[]): T[] {
  const levels = ['BARANGAY', 'MUNICIPALITY_CITY', 'PROVINCE', 'REGION', 'COUNTRY'];
  const rank = (room: T) => {
    const i = room.scope_type === 'LOCAL' ? levels.indexOf(room.geo_level ?? '') : -1;
    return i < 0 ? levels.length : i;
  };
  return rooms.map((room, index) => ({ room, index }))
    .sort((a, b) => rank(a.room) - rank(b.room) || a.index - b.index)
    .map(({ room }) => room);
}

export function isLocationWallShare(body: unknown): boolean {
  return typeof body === 'string' && /^\s*\[\[BUKLOD_SHARED_POST:[0-9a-f-]{36}\]\]/i.test(body);
}

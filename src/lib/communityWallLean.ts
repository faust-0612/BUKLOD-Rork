// Write policy only. Historical galleries keep their original read limits.
export const WALL_NEW_PHOTOS = 1;
export const WALL_TEXT_MAX_CHARS = 24_000;
export const WALL_TEXT_LIMIT_NOTICE = 'A post can contain up to 24,000 characters.';
export const WALL_BYTES = 100 * 1024;
export const WALL_NOTICE = 'Post text or one static photo. Videos, reels and GIFs are unavailable.';

export function checkWallDraft(photos: readonly {uri: string; mimeType?: string | null}[], moving: boolean) {
  if (moving || photos.length > WALL_NEW_PHOTOS || photos.some(photo =>
    /^(video\/|image\/gif)/i.test(photo.mimeType || '') || /\.gif(?:[?#]|$)/i.test(photo.uri)
  )) throw new Error(WALL_NOTICE);
}

export async function encodeWallPhoto<T extends {width:number; height:number; sizeBytes:number}>(
  encode: (edge:number, quality:number) => Promise<T>
): Promise<T> {
  for (const [edge, quality] of [[960, .74], [768, .60], [576, .48]]) {
    const photo = await encode(edge, quality);
    if ([photo.width, photo.height, photo.sizeBytes].every(n => Number.isSafeInteger(n) && n > 0)
        && Math.max(photo.width, photo.height) <= edge && photo.sizeBytes <= WALL_BYTES) return photo;
  }
  throw new Error('Could not fit this photo within 100 KiB. Choose another photo or post text only.');
}

// Only reopen optional Wall uploads after measured headroom is available.
// RuntimeConfig's general featureEnabled() defaults missing keys to true.
export function wallPhotoCapacity(features?: Record<string, boolean> | null) {
  return features?.wall_photo_capacity_available === true;
}
export const WALL_STORAGE_NOTICE = 'New Wall photos are paused to save storage. You can still post text.';

export function checkWallPhotoCapacity(available: boolean, photos?: readonly {mediaPath?: string | null}[]) {
  if (!available && photos?.some(photo => !photo.mediaPath?.trim())) throw new Error(WALL_STORAGE_NOTICE);
}

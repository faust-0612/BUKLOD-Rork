export const CONNECT_MEDIA_FILE_LIMIT = 25 * 1024 * 1024;
export const CONNECT_MEDIA_ACCOUNT_LIMIT = 200 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isConnectMediaIdentity(c, id) {
  return !!c && UUID.test(c.userId) && UUID.test(c.containerId) &&
    (c.mode === 'direct' || c.mode === 'scope') &&
    typeof id === 'string' && id.startsWith('local-') && UUID.test(id.slice(6));
}
export function connectMediaSafeName(value) {
  return String(value ?? '').trim().replace(/[^\p{L}\p{N}._()\- ]/gu, '_').replace(/\s+/g, ' ').slice(0,120) || 'attachment';
}
export function validConnectMediaManifest(media) {
  return Array.isArray(media) && media.length >= 1 && media.length <= 12 &&
    media.every(f => f && typeof f.name === 'string' && f.name.length > 0 && f.name === connectMediaSafeName(f.name) &&
      typeof f.mimeType === 'string' && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(f.mimeType) && f.mimeType.length <= 128 &&
      Number.isSafeInteger(f.size) && f.size > 0 && f.size <= CONNECT_MEDIA_FILE_LIMIT) &&
    media.reduce((n,f)=>n+f.size,0) <= CONNECT_MEDIA_ACCOUNT_LIMIT &&
    (media.length === 1 || media.every(f => f.mimeType.startsWith('image/')));
}
export function connectMediaObjectPath(c,id,index,file) {
  if (!isConnectMediaIdentity(c,id) || !Number.isInteger(index) || index < 0 || index >= 12 || !validConnectMediaManifest([file])) throw Error('Invalid queued attachment.');
  return c.mode+'/'+c.containerId+'/'+c.userId+'/'+id.slice(6)+'-'+index+'-'+file.name;
}
export function sameConnectMediaBytes(a,b) {
  if (a.byteLength !== b.byteLength) return false;
  for(let i=0;i<a.byteLength;i++) if(a[i]!==b[i]) return false;
  return true;
}

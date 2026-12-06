export function connectCachedPhotoKey(userId,mode,containerId,path) {
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(!uuid.test(userId??'') || !uuid.test(containerId??'') || !['direct','scope'].includes(mode) || typeof path!=='string' || path.length>1024) return null;
  const prefix=mode+'/'+containerId+'/';
  if(!path.startsWith(prefix) || path.includes('..') || path.includes('\\'))return null;
  return 'buklod-connect-photo-v1:'+userId+':'+mode+':'+containerId+':'+path;
}

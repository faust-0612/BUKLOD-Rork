// Public display metadata only; audio identity and asset URLs never come from this document.
export type TrackPresentation = { title?: string; artist?: string; description?: string; cover?: string; hidden?: boolean; order?: number };
export type MusicPresentation = { title: string; album: string; description: string; cover: string; tracks: Record<string, TrackPresentation> };
export type VersionedMusicPresentation = { revision: number; presentation: MusicPresentation };
export const MUSIC_COVER_LIMIT = 32768;
export const MUSIC_CONFIG_LIMIT = 262144;
export const DEFAULT_MUSIC_PRESENTATION: MusicPresentation = { title: 'Music', album: 'EF MAGAJ MUSIC', description: '', cover: '', tracks: {} };
const trackKeys = new Set(['title','artist','description','cover','hidden','order']);
const topKeys = new Set(['title','album','description','cover','tracks']);
export const validTrackId = (id: string) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) && !['constructor','prototype','__proto__'].includes(id);
const object = (x: unknown): x is Record<string,unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x));
const clean = (x: unknown, max: number, required = false): string => {
  if(typeof x !== 'string' || x.length > max || (required && !x.trim())) throw Error('Invalid display text.');
  return x.trim();
};
export function validCover(x: unknown): x is string {
  if(x === '') return true;
  if(typeof x !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(x)) return false;
  const b64 = x.slice(23);
  return b64.length % 4 === 0 && b64.length / 4 * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0) <= MUSIC_COVER_LIMIT;
}
export function validateMusicPresentation(x: unknown): MusicPresentation {
  if(!object(x) || Object.keys(x).some(k=>!topKeys.has(k)) || !object(x.tracks) || Object.keys(x.tracks).length > 128) throw Error('Invalid music settings.');
  if(!validCover(x.cover)) throw Error('Choose a compressed JPEG cover of at most 32 KiB.');
  const tracks: Record<string, TrackPresentation> = Object.create(null);
  for(const [id, v] of Object.entries(x.tracks)) {
    if(!validTrackId(id) || !object(v) || Object.keys(v).some(k=>!trackKeys.has(k))) throw Error('Invalid song settings.');
    const t: TrackPresentation = {};
    if(v.title !== undefined) t.title = clean(v.title,160,true);
    if(v.artist !== undefined) t.artist = clean(v.artist,160);
    if(v.description !== undefined) t.description = clean(v.description,500);
    if(v.cover !== undefined) { if(!validCover(v.cover)) throw Error('Invalid song cover.'); t.cover=v.cover; }
    if(v.hidden !== undefined) { if(typeof v.hidden!=='boolean') throw Error('Invalid visibility.'); t.hidden=v.hidden; }
    if(v.order !== undefined) { if(typeof v.order!=='number'||!Number.isInteger(v.order)||v.order<0||v.order>10000) throw Error('Invalid song order.'); t.order=v.order; }
    tracks[id]=t;
  }
  const result = {title:clean(x.title,80,true), album:clean(x.album,160,true),description:clean(x.description,500),cover:x.cover,tracks};
  // UTF-8 conservative upper bound (no native TextEncoder requirement).
  const encoded = JSON.stringify(result);
  if(encodeURIComponent(encoded).replace(/%[0-9A-F]{2}/gi,'x').length > MUSIC_CONFIG_LIMIT - 2048) throw Error('Music settings are too large. Use smaller cover images.');
  return result;
}
export function parseVersionedMusicPresentation(x: unknown): VersionedMusicPresentation {
  if(!object(x)||typeof x.revision!=='number'||!Number.isSafeInteger(x.revision)||x.revision<0) throw Error('Invalid music revision.');
  return {revision:x.revision,presentation:validateMusicPresentation(x.presentation)};
}
export function presentedMusicTracks<T extends {id:string;title:string;artist?:string;description?:string;cover?:string}>(assets: readonly T[], config: MusicPresentation) {
  return assets.map((asset,index)=>{
    const t=config.tracks[asset.id]??{};
    return {...asset,title:t.title??asset.title,artist:t.artist??asset.artist??'EF MAGAJ',description:t.description??asset.description??'',cover:t.cover!==undefined?(t.cover||config.cover):(asset.cover||config.cover),hidden:t.hidden===true,order:t.order??index,originalIndex:index};
  }).filter(t=>!t.hidden).sort((a,b)=>a.order-b.order||a.originalIndex-b.originalIndex);
}

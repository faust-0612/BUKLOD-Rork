import { wallAudioMixEnabled } from '@/lib/buklodWallAudioReleaseFlags';
import { supabase } from '@/lib/supabase';
import {BUKLOD_MUSIC_PAGE_SIZE,type BuklodMusicFolder,type BuklodMusicCategory} from '@/lib/buklodMusicCategories';

// Owner retired the hosted music library. Future music must use offline assets.
export function onlineBuklodMusicEnabled(): boolean { return false; }

export const BUKLOD_POST_MOTION_PRESETS = [
  'none', 'zoom', 'pan', 'float', 'fade',
  'rain', 'storm', 'snow', 'mist', 'sparkles', 'fireflies', 'petals',
  'sunrays', 'dust', 'bokeh', 'stars', 'autumn', 'underwater',
] as const;
export const BUKLOD_POST_MOTION_AMBIENCES = [
  'rain', 'storm', 'snow', 'mist', 'sparkles', 'fireflies', 'petals',
  'sunrays', 'dust', 'bokeh', 'stars', 'autumn', 'underwater',
] as const;
export const BUKLOD_POST_MOTION_LABELS: Record<typeof BUKLOD_POST_MOTION_PRESETS[number], string> = {
  none: 'No effect', zoom: 'Slow zoom', pan: 'Cinematic pan',
  float: 'Gentle float', fade: 'Soft fade', rain: 'Rainfall',
  storm: 'Heavy rain', snow: 'Snowfall', mist: 'Morning mist',
  sparkles: 'Sparkles', fireflies: 'Fireflies', petals: 'Flower petals',
  sunrays: 'Sun rays', dust: 'Floating dust', bokeh: 'Bokeh lights',
  stars: 'Twinkling stars', autumn: 'Autumn leaves',
  underwater: 'Underwater glow',
};
export type BuklodPostMotionPreset = typeof BUKLOD_POST_MOTION_PRESETS[number];
export type BuklodPostMusicTrack = {
  id: string; title: string; artist: string | null;
  audio_path: string; mime_type: string | null; category?: BuklodMusicCategory;
};
export type BuklodPostCreative = {
  post_id: string;
  motion_preset: BuklodPostMotionPreset;
  music_track_id: string | null;
  music_clip_start_seconds: number | null;
  music_clip_duration_seconds: number | null;
  music_volume?: number | null;
  video_volume?: number | null;
  music: BuklodPostMusicTrack | null;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function normalizeBuklodMotion(v: unknown): BuklodPostMotionPreset {
  return BUKLOD_POST_MOTION_PRESETS.includes(v as BuklodPostMotionPreset) ? v as BuklodPostMotionPreset : 'none';
}
export async function listBuklodPostMusic(
 search='',folder:BuklodMusicFolder='all',offset=0,pageSize=BUKLOD_MUSIC_PAGE_SIZE,
):Promise<BuklodPostMusicTrack[]>{
 if (!onlineBuklodMusicEnabled()) return [];
 const limit=Math.max(1,Math.min(60,Math.floor(pageSize)||BUKLOD_MUSIC_PAGE_SIZE));
 const from=Math.max(0,Math.floor(offset)||0);
 let q=(supabase as any).from('buklod_music_library')
   .select('id,title,artist,audio_path,mime_type,category').eq('is_active',true)
   .order('sort_order',{ascending:true}).order('title',{ascending:true}).order('id',{ascending:true})
   .range(from,from+limit-1);
 const term=search.trim().replace(/[%,()_]/g,'').slice(0,64);
 if(term)q=q.or('title.ilike.%'+term+'%,artist.ilike.%'+term+'%');
 if(folder!=='all')q=q.eq('category',folder);
 const {data,error}=await q;
 if(error)throw error;
 return (data??[]).filter((t:any)=>UUID.test(String(t.id))&&!!t.audio_path)
   .map((t:any)=>({...t,category:t.category??'others'}));
}
export async function loadBuklodPostCreatives(ids: string[]): Promise<Record<string, BuklodPostCreative>> {
  const unique = [...new Set(ids.filter(id => UUID.test(id)))];
  const rows: any[] = [];
  for (let offset=0; offset<unique.length; offset+=80) {
    const { data, error } = await (supabase as any).from('buklod_post_creatives')
      .select('post_id,music_track_id,motion_preset,music_clip_start_seconds,music_clip_duration_seconds'+(wallAudioMixEnabled()?',music_volume,video_volume':'')).in('post_id', unique.slice(offset, offset+80));
    if (error) throw error;
    rows.push(...(data ?? []));
  }
  const musicIds = [...new Set(rows.map(r => String(r.music_track_id ?? '')).filter(id => UUID.test(id)))];
  const tracks = new Map<string, BuklodPostMusicTrack>();
  for (let offset=0; onlineBuklodMusicEnabled() && offset<musicIds.length; offset+=80) {
    const { data, error } = await (supabase as any).from('buklod_music_library')
      .select('id,title,artist,audio_path,mime_type').eq('is_active', true)
      .in('id', musicIds.slice(offset, offset+80));
    if (error) throw error;
    for (const track of data ?? []) if (track?.audio_path) tracks.set(String(track.id), track);
  }
  const result: Record<string, BuklodPostCreative> = {};
  for (const r of rows) {
    const id=String(r.post_id);
    result[id]={post_id:id, music_track_id:r.music_track_id ?? null,
      motion_preset:normalizeBuklodMotion(r.motion_preset),
      music_clip_start_seconds:r.music_clip_start_seconds == null ? null : Number(r.music_clip_start_seconds),
      music_clip_duration_seconds:r.music_clip_duration_seconds == null ? null : Number(r.music_clip_duration_seconds),
      music_volume:r.music_volume == null ? null : Number(r.music_volume),
      video_volume:r.video_volume == null ? null : Number(r.video_volume),
      music:tracks.get(String(r.music_track_id ?? '')) ?? null};
  }
  return result;
}
export async function saveBuklodPostCreative(input: {
  postId:string; userId:string; musicTrackId:string|null; motionPreset:BuklodPostMotionPreset;
  clipStartSeconds?:number|null; clipDurationSeconds?:number|null;
  musicVolume?:number|null; videoVolume?:number|null;
}) {
  // Retired soundtrack selections in old drafts must not block posting.
  if (!onlineBuklodMusicEnabled()) input = { ...input, musicTrackId: null, clipStartSeconds: null, clipDurationSeconds: null };
  const motion = normalizeBuklodMotion(input.motionPreset);
  if (motion === 'none' && !input.musicTrackId) return;
  if (!UUID.test(input.postId) || !UUID.test(input.userId)) throw new Error('Invalid post/account ID.');
  const hasClip = !!input.musicTrackId && input.clipStartSeconds != null && input.clipDurationSeconds != null;
  const clipStart = hasClip ? Number(input.clipStartSeconds) : null;
  const clipDuration = hasClip ? 30 : null;
  const musicVolume = hasClip ? Number(input.musicVolume ?? 1) : null;
  const videoVolume = hasClip ? Number(input.videoVolume ?? 1) : null;
  if(hasClip && (!Number.isFinite(musicVolume) || !Number.isFinite(videoVolume) ||
    musicVolume! < 0 || musicVolume! > 1 || videoVolume! < 0 || videoVolume! > 1)) {
    throw new Error('Choose valid music/video volume from 0% to 100%.');
  }
  if (hasClip && (!Number.isFinite(clipStart) || !Number.isFinite(clipDuration) ||
    clipStart! < 0 || clipStart! > 21600 || clipDuration! !== 30)) {
    throw new Error('Select a valid 30-second music clip.');
  }
  const { error } = await (supabase as any).from('buklod_post_creatives').insert({
    post_id:input.postId, created_by:input.userId,
    music_track_id:input.musicTrackId, motion_preset:motion,
    music_clip_start_seconds:clipStart, music_clip_duration_seconds:clipDuration,
    ...(wallAudioMixEnabled()?{music_volume:musicVolume,video_volume:videoVolume}:{}),
  });
  if (error) throw error;
}
// Short-lived in-memory signed-URL cache avoids repeated roundtrips on Wall navigation.
// Never store signed URLs on disk or keep them near their one-hour expiry.
const musicUrlCache = new Map<string, { url: string; until: number }>();
/** Only resolves a music URL on demand for a visible post or user preview. */
export async function resolveBuklodPostMusicUrl(track: BuklodPostMusicTrack): Promise<string> {
  if (!onlineBuklodMusicEnabled()) throw new Error('Online BUKLOD Music is retired.');
  const original = String(track.audio_path ?? '').trim();
  if (!original) throw new Error('Music file unavailable.');
  if (/^https:\/\//i.test(original)) return original;
  const sessionResult = await supabase.auth.getSession();
  const accountScope = sessionResult.data.session?.user?.id ?? 'anonymous';
  const cacheKey = accountScope + ':' + original;
  const cached = musicUrlCache.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.url;
  if (cached) musicUrlCache.delete(cacheKey);
  if (/^http:\/\//i.test(original)) throw new Error('Insecure music URL blocked.');
  const path = original.replace(/^\/+/, '');
  const bare = path.replace(/^buklod-music-library\//i, '');
  let message = '';
  for (const candidate of [...new Set([path,bare])]) {
    const { data, error } = await (supabase as any).storage
      .from('buklod-music-library').createSignedUrl(candidate, 3600);
    if (!error && data?.signedUrl) {
      const url = String(data.signedUrl);
      if (musicUrlCache.size >= 80) musicUrlCache.clear();
      musicUrlCache.set(cacheKey, { url, until: Date.now() + 10 * 60_000 });
      return url;
    }
    message = String(error?.message ?? message);
  }
  throw new Error(message || 'Secure music URL unavailable.');
}

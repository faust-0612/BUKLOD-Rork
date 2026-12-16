import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { DEFAULT_MUSIC_PRESENTATION, parseVersionedMusicPresentation, validateMusicPresentation, type MusicPresentation, type VersionedMusicPresentation } from './efMagajPresentationModel';
const CACHE_KEY='buklod.ef-magaj.public-presentation.v1';
let current:VersionedMusicPresentation={revision:0,presentation:DEFAULT_MUSIC_PRESENTATION};
let inFlight:Promise<VersionedMusicPresentation>|null=null;
let cacheWrite:Promise<unknown>=Promise.resolve();
export async function cachedMusicPresentation():Promise<VersionedMusicPresentation>{
  try{const raw=await AsyncStorage.getItem(CACHE_KEY);if(raw){const row=parseVersionedMusicPresentation(JSON.parse(raw));if(row.revision>current.revision)current=row;}}catch{/* default/local bundle remains usable */}
  return current;
}
async function accept(row:VersionedMusicPresentation){
  if(row.revision>=current.revision){current=row;const value=JSON.stringify(row);cacheWrite=cacheWrite.catch(()=>undefined).then(()=>AsyncStorage.setItem(CACHE_KEY,value));try{await cacheWrite;}catch{/* best effort offline metadata */}}
  return current;
}
export async function refreshMusicPresentation():Promise<VersionedMusicPresentation>{
  if(inFlight)return inFlight;
  inFlight=(async()=>{
    const {data,error}=await (supabase as any).from('buklod_ef_magaj_presentation_v1').select('revision,presentation').eq('singleton',true).single();
    if(error)throw error;
    return accept(parseVersionedMusicPresentation(data));
  })().finally(()=>{inFlight=null;});
  return inFlight;
}
export async function assertMusicSystemAdmin():Promise<void>{
  const {data,error}=await supabase.rpc('is_system_admin');
  if(error||data!==true)throw Error('System Admin authorization required.');
}
export async function saveMusicPresentation(revision:number,presentation:MusicPresentation){
  await assertMusicSystemAdmin();
  const validated=validateMusicPresentation(presentation);
  const {data,error}=await (supabase as any).rpc('save_buklod_ef_magaj_presentation_v1',{p_expected_revision:revision,p_presentation:validated});
  if(error)throw Error(error.message||'Unable to save music settings.');
  return accept(parseVersionedMusicPresentation(data));
}

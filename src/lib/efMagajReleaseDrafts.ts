import {Platform} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {assertMusicSystemAdmin} from './efMagajPresentation';
import {createMusicReleaseZip,musicReleaseManifestBytes,releaseAudioExtension,MAX_AUDIO_BYTES,MAX_BATCH_BYTES,MAX_BATCH_TRACKS} from './efMagajReleaseBundle';
import {validateMusicPresentation,DEFAULT_MUSIC_PRESENTATION,type TrackPresentation} from './efMagajPresentationModel';
export type MusicDraft={id:string;title:string;artist:string;description:string;cover:string;extension:string;bytes:number;asset:DocumentPicker.DocumentPickerAsset};
export async function pickMusicDrafts(current:readonly MusicDraft[]):Promise<MusicDraft[]>{
  // Web pickers must be initiated by the original tap, not an awaited network call.
  // Only the guarded admin screen calls this helper; recheck server role before accepting files.
  const result=await DocumentPicker.getDocumentAsync({type:['audio/*','application/ogg'],multiple:true,copyToCacheDirectory:true,base64:false});
  if(result.canceled)return [];
  await assertMusicSystemAdmin();
  let total=current.reduce((n,x)=>n+x.bytes,0);
  if(current.length+result.assets.length>MAX_BATCH_TRACKS)throw Error('Export at most 10 new songs per batch.');
  return result.assets.map(asset=>{
    const extension=releaseAudioExtension(asset.name);
    const bytes=Number(asset.size??asset.file?.size??(Platform.OS==='web'?0:new File(asset.uri).size));
    if(!Number.isSafeInteger(bytes)||bytes<1||bytes>MAX_AUDIO_BYTES)throw Error('Choose audio files of 1 byte to 25 MiB.');
    if((total+=bytes)>MAX_BATCH_BYTES)throw Error('Export at most 32 MiB of audio per batch.');
    return {id:'ef-'+Crypto.randomUUID(),title:asset.name.replace(/\.[^.]+$/,'').slice(0,160),artist:'EF MAGAJ',description:'',cover:'',extension,bytes,asset};
  });
}
export async function exportMusicDrafts(drafts:readonly MusicDraft[]):Promise<void>{
  await assertMusicSystemAdmin();
  if(!drafts.length||drafts.length>MAX_BATCH_TRACKS||drafts.reduce((n,x)=>n+x.bytes,0)>MAX_BATCH_BYTES)throw Error('Invalid release batch.');
  const overrides:Record<string,TrackPresentation>={};
  for(const d of drafts)overrides[d.id]={title:d.title,artist:d.artist,description:d.description,cover:d.cover};
  const settings=validateMusicPresentation({...DEFAULT_MUSIC_PRESENTATION,tracks:overrides});
  const entries:{name:string;bytes:Uint8Array}[]=[];
  for(const d of drafts){
    const ext=releaseAudioExtension('file.'+d.extension);
    const data=Platform.OS==='web'&&d.asset.file?new Uint8Array(await d.asset.file.arrayBuffer()):new Uint8Array(await new File(d.asset.uri).arrayBuffer());
    if(data.length!==d.bytes||data.length>MAX_AUDIO_BYTES)throw Error('Selected audio changed. Select it again.');
    entries.push({name:d.id+'.'+ext,bytes:data});
  }
  const manifest={version:1,tracks:drafts.map(d=>({id:d.id,file:d.id+'.'+d.extension,bytes:d.bytes,...settings.tracks[d.id]}))};
  entries.unshift({name:'music-release.json',bytes:musicReleaseManifestBytes(manifest)});
  const zip=createMusicReleaseZip(entries);
  const filename='ef-magaj-new-songs-'+Crypto.randomUUID()+'.zip';
  if(Platform.OS==='web'){
    const url=URL.createObjectURL(new Blob([zip.buffer as ArrayBuffer],{type:'application/zip'}));
    const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }else{
    if(!await Sharing.isAvailableAsync())throw Error('File sharing is not available on this device.');
    const file=new File(Paths.cache,filename);file.create();await file.write(zip);
    try{await Sharing.shareAsync(file.uri,{mimeType:'application/zip',dialogTitle:'Export BUKLOD music release'});}finally{/* Keep exported ZIP in cache until the OS share recipient has finished reading. */}
  }
}

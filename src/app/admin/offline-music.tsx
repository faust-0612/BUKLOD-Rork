import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {router,useFocusEffect} from 'expo-router';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {Asset} from 'expo-asset';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import {setAudioModeAsync,setIsAudioActiveAsync,useAudioPlayer,useAudioPlayerStatus} from 'expo-audio';
import {AdminGate} from '@/components/AdminGate';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {EF_MAGAJ_TRACKS} from '@/data/efMagajMusic';
import {assertMusicSystemAdmin,refreshMusicPresentation,saveMusicPresentation} from '@/lib/efMagajPresentation';
import {validCover,DEFAULT_MUSIC_PRESENTATION,type MusicPresentation,type TrackPresentation} from '@/lib/efMagajPresentationModel';
import {pickMusicDrafts,exportMusicDrafts,type MusicDraft} from '@/lib/efMagajReleaseDrafts';
import {isBuklodPttVoiceActive,requestBuklodAudioFocus,subscribeBuklodAudioFocus,subscribeBuklodPttVoiceActivity} from '@/lib/buklodAudioFocus';
const FOCUS='ef-magaj-admin-preview';
export default function OfflineMusicManager(){return <AdminGate><MusicEditor/></AdminGate>;}
function MusicEditor(){
 const {theme}=useBuklodTheme();
 const [config,setConfig]=useState<MusicPresentation>(DEFAULT_MUSIC_PRESENTATION);
 const [revision,setRevision]=useState(0);
 const [busy,setBusy]=useState(true);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const [editing,setEditing]=useState<string|null>(null);
 const [drafts,setDrafts]=useState<MusicDraft[]>([]);
 const [previewId,setPreviewId]=useState<string|null>(null);
 const preview=useAudioPlayer(null);const audio=useAudioPlayerStatus(preview);
 const ticket=useRef(0);const alive=useRef(false);const focused=useRef(false);const operation=useRef(false);
 const pause=useCallback(()=>{ticket.current++;try{preview.pause();}catch{}setPreviewId(null);},[preview]);
 useFocusEffect(useCallback(()=>{focused.current=true;return()=>{focused.current=false;pause();};},[pause]));
 useEffect(()=>{alive.current=true;const off=subscribeBuklodAudioFocus(owner=>{if(owner!==FOCUS)pause();});const ptt=subscribeBuklodPttVoiceActivity(active=>{if(active)pause();});return()=>{alive.current=false;off();ptt();ticket.current++;};},[pause]);
 const run=async(action:()=>Promise<void>)=>{
  if(operation.current)return;operation.current=true;setBusy(true);setError('');setNotice('');
  try{await action();}catch(e){if(alive.current)setError(e instanceof Error?e.message:'Unable to complete music adjustment.');}
  finally{operation.current=false;if(alive.current)setBusy(false);}
 };
 const reload=async()=>{await assertMusicSystemAdmin();const row=await refreshMusicPresentation();if(alive.current){setConfig(row.presentation);setRevision(row.revision);}};
 useEffect(()=>{void run(reload);},[]);
 const setTrack=(id:string,value:TrackPresentation)=>setConfig(c=>({...c,tracks:{...c.tracks,[id]:{...c.tracks[id],...value}}}));
 const moveTrack=(id:string,delta:number)=>setConfig(c=>{
   const ids=EF_MAGAJ_TRACKS.map((t,i)=>({id:t.id,order:c.tracks[t.id]?.order??i,index:i})).sort((a,b)=>a.order-b.order||a.index-b.index).map(t=>t.id);
   const from=ids.indexOf(id),to=from+delta;if(from<0||to<0||to>=ids.length)return c;
   [ids[from],ids[to]]=[ids[to],ids[from]];const next={...c.tracks};ids.forEach((key,i)=>{next[key]={...next[key],order:i};});return {...c,tracks:next};
 });
 const setDraft=(id:string,value:Partial<MusicDraft>)=>setDrafts(xs=>xs.map(x=>x.id===id?{...x,...value}:x));
 const cover=async(target:'album'|string)=>{
   const pick=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:false,quality:1});
   if(pick.canceled)return;await assertMusicSystemAdmin();
   const a=pick.assets[0];if(!a?.uri)throw Error('Choose an image.');
   const resize=a.width>=a.height?{width:384}:{height:384};
   const image=await ImageManipulator.manipulateAsync(a.uri,[{resize}],{compress:0.55,format:ImageManipulator.SaveFormat.JPEG,base64:true});
   const uri='data:image/jpeg;base64,'+(image.base64??'');
   if(!validCover(uri))throw Error('Cover is larger than 32 KiB. Choose a simpler image.');
   if(target==='album')setConfig(c=>({...c,cover:uri}));else if(drafts.some(d=>d.id===target))setDraft(target,{cover:uri});else setTrack(target,{cover:uri});
 };
 const playPreview=async(id:string,source:number|string)=>{
  if(previewId===id&&audio.playing){pause();return;}
  const n=++ticket.current;const current=()=>alive.current&&focused.current&&n===ticket.current&&!isBuklodPttVoiceActive();
  try{
   if(!current())return;preview.pause();setPreviewId(id);setError('');await setIsAudioActiveAsync(true);if(!current())return;
   await setAudioModeAsync({playsInSilentMode:true,shouldRouteThroughEarpiece:false,interruptionMode:'mixWithOthers'});if(!current())return;
   let uri:string;if(typeof source==='number'){const asset=Asset.fromModule(source);await asset.downloadAsync();uri=asset.localUri??asset.uri;}else uri=source;
   if(!current())return;preview.replace(uri);
   const start=Date.now();while(current()&&!preview.isLoaded&&Date.now()-start<5000)await new Promise(r=>setTimeout(r,75));
   if(!current())return;if(!preview.isLoaded)throw Error('Unable to decode selected audio.');
   requestBuklodAudioFocus(FOCUS);preview.play();
  }catch(e){if(current()){setError(e instanceof Error?e.message:'Unable to preview.');setPreviewId(null);}}
 };
 const label=(text:string)=><Text style={{color:theme.textSecondary,fontWeight:'600',marginTop:8}}>{text}</Text>;
 const input=(title:string,value:string,onChangeText:(s:string)=>void,maxLength:number)=><View>{label(title)}<TextInput accessibilityLabel={title} value={value} onChangeText={onChangeText} editable={!busy} maxLength={maxLength} style={{borderWidth:1,borderColor:theme.border,borderRadius:8,padding:10,color:theme.textPrimary,backgroundColor:theme.inputSurface,minHeight:44}}/></View>;
 const button=(title:string,onPress:()=>void,primary=false,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled:busy||disabled}} disabled={busy||disabled} onPress={onPress} style={{minHeight:44,paddingHorizontal:12,paddingVertical:10,borderRadius:10,justifyContent:'center',backgroundColor:primary?theme.accent:theme.accentSoft,opacity:(busy||disabled)?0.5:1}}><Text style={{color:primary?theme.onAccent:theme.accent,fontWeight:'700',textAlign:'center'}}>{title}</Text></Pressable>;
 const section={backgroundColor:theme.cardSurface,borderRadius:14,borderWidth:1,borderColor:theme.border,padding:14,gap:8};
 const image=(uri:string)=>(uri?<Image source={{uri}} accessibilityLabel="Cover preview" style={{width:100,height:100,borderRadius:12}}/>:<MaterialCommunityIcons name="music-circle-outline" size={54} color={theme.accent}/>);
 return <SafeAreaView edges={['top','bottom']} style={{flex:1,backgroundColor:theme.canvas}}><ScrollView contentContainerStyle={{padding:14,gap:12}}>
 <View style={{flexDirection:'row',alignItems:'center',gap:8}}>{button('Back',()=>router.back())}<Text style={{fontSize:23,color:theme.textPrimary,fontWeight:'800',flex:1}}>Music Manager</Text></View>
 {busy?<ActivityIndicator color={theme.accent}/>:null}{error?<Text accessibilityRole="alert" style={{color:theme.danger}}>{error}</Text>:null}{notice?<Text accessibilityRole="alert" style={{color:theme.success}}>{notice}</Text>:null}
 <View style={section}><Text style={{fontSize:18,fontWeight:'800',color:theme.textPrimary}}>Album & player</Text>{image(config.cover)}<View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{button('Change cover',()=>void run(()=>cover('album')),false,!revision)}{button('Remove cover',()=>setConfig(c=>({...c,cover:''})),false,!revision)}</View>
 {input('Player title',config.title,s=>setConfig(c=>({...c,title:s})),80)}{input('Album name',config.album,s=>setConfig(c=>({...c,album:s})),160)}{input('Description',config.description,s=>setConfig(c=>({...c,description:s})),500)}
 {button('Save & publish display settings',()=>void run(async()=>{const row=await saveMusicPresentation(revision,config);setConfig(row.presentation);setRevision(row.revision);setNotice('Display settings published. Users receive them on the next Music screen open.');}),true,!revision)}{button('Reload saved settings',()=>void run(reload))}
 </View>
 <View style={section}><Text style={{fontSize:18,fontWeight:'800',color:theme.textPrimary}}>Published audio assets</Text>
 {[...EF_MAGAJ_TRACKS].sort((a,b)=>(config.tracks[a.id]?.order??EF_MAGAJ_TRACKS.indexOf(a))-(config.tracks[b.id]?.order??EF_MAGAJ_TRACKS.indexOf(b))).map(t=>{const m=config.tracks[t.id]??{};const expanded=editing===t.id;return <View key={t.id} style={{borderBottomWidth:1,borderColor:theme.border,paddingVertical:8,gap:8}}><Pressable accessibilityRole="button" onPress={()=>setEditing(expanded?null:t.id)} style={{flexDirection:'row',alignItems:'center',minHeight:44,gap:8}}><Text style={{flex:1,color:theme.textPrimary,fontWeight:'700'}}>{m.title??t.title}{m.hidden?' (hidden)':''}</Text><MaterialCommunityIcons name={expanded?'chevron-up':'chevron-down'} size={24} color={theme.accent}/></Pressable>
 {expanded?<>{image(m.cover!==undefined?(m.cover||config.cover):(t.cover||config.cover))}{button('Change song image',()=>void run(()=>cover(t.id)),false,!revision)}{button('Use album image',()=>setTrack(t.id,{cover:''}))}{input('Song title',m.title??t.title,s=>setTrack(t.id,{title:s}),160)}{input('Artist',m.artist??t.artist??'EF MAGAJ',s=>setTrack(t.id,{artist:s}),160)}{input('Song description',m.description??t.description??'',s=>setTrack(t.id,{description:s}),500)}<View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>{button(m.hidden?'Show song':'Hide song',()=>setTrack(t.id,{hidden:!m.hidden}))}{button('Move earlier',()=>moveTrack(t.id,-1))}{button('Move later',()=>moveTrack(t.id,1))}{button(previewId===t.id&&audio.playing?'Pause preview':'Play preview',()=>void playPreview(t.id,t.source))}</View></>:null}</View>;})}
 {button('Save song changes',()=>void run(async()=>{const row=await saveMusicPresentation(revision,config);setConfig(row.presentation);setRevision(row.revision);setNotice('Song details published.');}),true,!revision)}
 </View>
 <View style={section}><Text style={{fontSize:18,fontWeight:'800',color:theme.textPrimary}}>Add songs</Text><Text style={{color:theme.textSecondary}}>Select audio from your device or Google Drive provider. New files stay in this session until exported for the existing app release. They are not published yet.</Text>
 {button('Select audio files',()=>void run(async()=>{const added=await pickMusicDrafts(drafts);setDrafts(x=>[...x,...added]);}),true,!revision)}
 {drafts.map(d=><View key={d.id} style={{borderTopWidth:1,borderColor:theme.border,paddingTop:8,gap:6}}>{input('New song title',d.title,s=>setDraft(d.id,{title:s}),160)}{input('New artist',d.artist,s=>setDraft(d.id,{artist:s}),160)}{input('New description',d.description,s=>setDraft(d.id,{description:s}),500)}{image(d.cover)}<View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{button('Choose song image',()=>void run(()=>cover(d.id)))}{button(previewId===d.id&&audio.playing?'Pause preview':'Play preview',()=>void playPreview(d.id,d.asset.uri))}{button('Remove from batch',()=>{if(previewId===d.id)pause();setDrafts(xs=>xs.filter(x=>x.id!==d.id));})}</View></View>)}
 {button(`Export ${drafts.length} song(s) for release`,()=>void run(async()=>{await exportMusicDrafts(drafts);setNotice('Release ZIP prepared. Save or transfer it to the authorized release workspace. Songs are not live until the app release is verified.');}),true,!drafts.length)}
 </View></ScrollView></SafeAreaView>;
}

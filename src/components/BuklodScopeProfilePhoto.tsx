import GenesisLivingWorldLayer from '@/features/season2/genesis/GenesisLivingWorldLayer';
import {isGenesisPreviewBuild} from '@/features/season2/genesis/genesisContract';
import {useGenesisHomeColor,type GenesisHomeColor} from '@/features/season2/genesis/genesisHomeSurface';
import React,{useCallback,useState} from 'react';
import {ActivityIndicator,Alert,Image,Pressable,StyleSheet,Text,View} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {notifyBuklodScopePhotoUpdated} from '@/hooks/useBuklodScopePhoto';
import {
 pickBuklodScopeHomeMedia,uploadBuklodScopeHomeAsset,
 signedBuklodScopeHomeAsset,rollbackBuklodScopeHomeAsset,
} from '@/lib/buklodScopeHomeAssets';

/** Same canonical media identity for a Cluster, Organization and Sub-organization. */
export default function BuklodScopeProfilePhoto({
 scopeId,scopeName,isAdmin,
}:{scopeId:string;scopeName:string;isAdmin:boolean}){
  const gc=useGenesisHomeColor();
  const styles=React.useMemo(()=>createStyles(gc),[gc]);
 const [url,setUrl]=useState<string|null>(null);
 const [path,setPath]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState('');
 const load=useCallback(async()=>{
   let {data,error}=await supabase.from('buklod_scopes')
     .select('profile_photo_path').eq('id',scopeId).maybeSingle();
   if(error)return;
   const nextPath=(data as any)?.profile_photo_path??null;
   setPath(nextPath);
   setUrl(await signedBuklodScopeHomeAsset(nextPath));
 },[scopeId]);
 useFocusEffect(useCallback(()=>{
   let active=true;
   void load().catch(()=>{if(active)setNote('Photo unavailable offline.');});
   return ()=>{active=false;};
 },[load]));
 const choose=async()=>{
   if(!isAdmin||busy)return;
   setBusy(true);setNote('');
   let uploaded:string|null=null;
   try{
     const asset=await pickBuklodScopeHomeMedia(true);
     if(!asset)return;
     const result=await uploadBuklodScopeHomeAsset({scopeId,kind:'profile',asset});
     uploaded=result.storagePath;
     const {data,error}=await supabase.from('buklod_scopes')
       .update({profile_photo_path:result.storagePath})
       .eq('id',scopeId).select('id').single();
     if(error||!data?.id)throw error??new Error('No profile photo was updated.');
     uploaded=null;
     await load();
     notifyBuklodScopePhotoUpdated(scopeId);
     setNote('Community profile photo updated.');
     // Old object removal is safe after the DB row points to the new one.
     if(path&&path!==result.storagePath)void rollbackBuklodScopeHomeAsset(path).catch(()=>undefined);
   }catch(e:any){
     if(uploaded)await rollbackBuklodScopeHomeAsset(uploaded).catch(()=>undefined);
     const message=e?.message??'Profile photo could not be updated.';
     setNote(message);
     Alert.alert('Community profile photo',message);
   }finally{setBusy(false);}
 };
 const initial=(scopeName||'B').trim().charAt(0).toUpperCase();
 return <View style={styles.wrap}>
   {isGenesisPreviewBuild()?<GenesisLivingWorldLayer surface="home"/>:null}
   <View style={styles.photoFrame}>
     {url?<Image source={{uri:url}} style={styles.photo} resizeMode="cover"/>:
       <View style={styles.fallback}>
         <Text style={styles.initial}>{initial}</Text>
       </View>}
   </View>
   <View style={{flex:1,minWidth:0,gap:3}}>
     <Text numberOfLines={1} style={styles.title}>{scopeName}</Text>
     <Text style={styles.subtitle}>Official Cluster / Organization profile</Text>
     {isAdmin&&(
       <Pressable accessibilityRole="button" accessibilityLabel="Upload or change community profile photo"
         disabled={busy} onPress={()=>void choose()} style={styles.action}>
         {busy?<ActivityIndicator size="small" color={gc('#0A704E', 'accent')}/>:
           <MaterialCommunityIcons name="camera-plus-outline" size={17} color={gc('#0A704E', 'accent')}/>}
         <Text style={styles.actionText}>{busy?'Uploading photo…':'Edit / Upload Profile Photo'}</Text>
       </Pressable>
     )}
     {!!note&&<Text accessibilityRole="alert" style={styles.note}>{note}</Text>}
   </View>
 </View>;
}
const createStyles=(gc:GenesisHomeColor)=>StyleSheet.create({
 wrap:{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:13,paddingVertical:11,
   backgroundColor:gc('#F3FBF7', 'card'),borderRadius:16,borderWidth:1,borderColor:gc('#B9E6D2', 'border')},
 photoFrame:{width:72,height:72,borderRadius:18,overflow:'hidden',borderWidth:1,borderColor:gc('#70C6A6', 'border')},
 photo:{width:72,height:72},
 fallback:{width:72,height:72,backgroundColor:gc('#D8F5E7', 'inset'),alignItems:'center',justifyContent:'center'},
 initial:{fontSize:29,fontWeight:'900',color:gc('#0E6846', 'accent')},
 title:{fontSize:14,fontWeight:'900',color:gc('#184734', 'ink')},
 subtitle:{fontSize:10,color:gc('#637F70', 'muted')},
 action:{flexDirection:'row',alignItems:'center',gap:6,minHeight:34,alignSelf:'flex-start',borderRadius:9,
   backgroundColor:gc('#D7F6E7', 'inset'),paddingHorizontal:10,paddingVertical:6},
 actionText:{fontSize:10,fontWeight:'900',color:gc('#0A704E', 'accent')},
 note:{fontSize:10,color:gc('#395E4F', 'muted')}
});

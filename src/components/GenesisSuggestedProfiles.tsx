import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {ProfileAvatar} from '@/components/ProfileAvatar';
import {visitMemberProfile} from '@/lib/buklodMemberProfile';
import {supabase} from '@/lib/supabase';
import {selectSuggestedProfiles,type SuggestedProfile} from '@/lib/genesisSuggestedProfiles';
import {GENESIS_PALETTE} from '@/features/season2/genesis/genesisContract';

/** Bounded, consent-by-tap rail; no contacts import, private notes or automatic follow. */
export default function GenesisSuggestedProfiles({viewerId,onFollow}:{
 viewerId:string; onFollow:(id:string,next:boolean)=>Promise<boolean|undefined>;
}){
 const [rows,setRows]=useState<SuggestedProfile[]>([]);
 const [pending,setPending]=useState<string[]>([]);
 const [failed,setFailed]=useState<string|null>(null);
 const [followed,setFollowed]=useState<string[]>([]);
 const busy=useRef(new Set<string>());
 const dismissed=useRef(new Set<string>());
 const generation=useRef(0);
 const mounted=useRef(true);
 const completed=useRef(new Set<string>());
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useFocusEffect(useCallback(()=>{
  const token=++generation.current;
  let current=true;
  setPending([...busy.current]);
  void (async()=>{
   try{
    const {data:{session}}=await supabase.auth.getSession();
    if(!current||session?.user?.id!==viewerId) return;
    const {data,error}=await supabase.rpc('buklod_connect_suggested_contacts_v1',{p_limit:24}).select('user_id,full_name,avatar_url');
    if(!current)return;
    if(error){setRows([]);return;}
    const ids=selectSuggestedProfiles(data,viewerId,[],24).map(x=>x.userId);
    if(!ids.length){setRows([]);return;}
    const existing=await supabase.from('buklod_user_follows').select('followed_user_id')
      .eq('follower_id',viewerId).in('followed_user_id',ids);
    if(!current||generation.current!==token)return;
    if(existing.error){setRows([]);return;}
    const after=await supabase.auth.getSession();
    if(!current||after.data.session?.user?.id!==viewerId)return;
    const exclusions=(existing.data??[]).map((x:any)=>String(x.followed_user_id));
    setRows(selectSuggestedProfiles(data,viewerId,[...exclusions,...dismissed.current,...completed.current],12));
   }catch{if(current)setRows([]);}
  })();
  return()=>{current=false;generation.current++;};
 },[viewerId]));
 const follow=async(id:string)=>{
  if(busy.current.has(id)||followed.includes(id))return;
  busy.current.add(id);
  setPending([...busy.current]);setFailed(null);
  try{
   const {data:{session}}=await supabase.auth.getSession();
   if(!mounted.current||session?.user?.id!==viewerId)return;
   const ok=await onFollow(id,true);
   if(!mounted.current)return;
   if(ok){completed.current.add(id);setFollowed(prev=>[...prev,id]);}
   else setFailed(id);
  }catch{if(mounted.current)setFailed(id);}
  finally{busy.current.delete(id);if(mounted.current)setPending([...busy.current]);}
 };
 if(!rows.length)return null;
 return <View style={s.section}>
  <View style={s.header}><View style={{flex:1}}><Text accessibilityRole="header" style={s.title}>Suggested to follow</Text><Text style={s.subtitle}>Discover people in your BUKLOD connections</Text></View><MaterialCommunityIcons name="account-multiple-outline" color={GENESIS_PALETTE.gold} size={24}/></View>
  <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled contentContainerStyle={s.rail}>
   {rows.map(row=>{
    const done=followed.includes(row.userId),loading=pending.includes(row.userId);
    return <View key={row.userId} style={s.card}>
     <Pressable accessibilityRole="button" accessibilityLabel={'Dismiss suggestion for '+row.name} style={s.dismiss} onPress={()=>{dismissed.current.add(row.userId);setRows(prev=>prev.filter(x=>x.userId!==row.userId));}}>
      <MaterialCommunityIcons name="close" size={18} color="#C7D5EE"/>
     </Pressable>
     <Pressable accessibilityRole="button" accessibilityLabel={'View profile of '+row.name} style={s.profile} onPress={()=>visitMemberProfile(row.userId,row.name)}>
      <ProfileAvatar userId={row.userId} uri={row.avatar} name={row.name} size={78}/>
      <Text numberOfLines={2} style={s.name}>{row.name}</Text>
     </Pressable>
     <Pressable disabled={done||loading} accessibilityRole="button" accessibilityState={{disabled:done||loading,busy:loading}} accessibilityLabel={(done?'Following ':'Follow ')+row.name} onPress={()=>void follow(row.userId)} style={[s.action,done&&s.done]}>
      {loading?<ActivityIndicator color="#061529" size="small"/>:<><MaterialCommunityIcons name={done?'check':'account-plus-outline'} size={17} color={done?'#F3D399':'#061529'}/><Text style={[s.actionText,done&&s.doneText]}>{done?'Following':'Follow'}</Text></>}
     </Pressable>
     {failed===row.userId?<Text accessibilityRole="alert" style={s.error}>Could not follow. Tap to retry.</Text>:null}
    </View>;
   })}
  </ScrollView>
 </View>;
}
const s=StyleSheet.create({
 section:{marginVertical:8,borderRadius:20,borderWidth:1,borderColor:'rgba(243,211,153,.34)',backgroundColor:'rgba(16,30,60,.76)',paddingVertical:12},
 header:{paddingHorizontal:13,flexDirection:'row',alignItems:'center',gap:8,marginBottom:9},
 title:{color:'#F8FAFF',fontSize:17,fontWeight:'800'},subtitle:{color:'#C7D5EE',fontSize:12,marginTop:3},
 rail:{gap:10,paddingHorizontal:12,paddingBottom:2},card:{width:154,minHeight:184,borderRadius:16,padding:10,backgroundColor:'rgba(24,42,75,.91)',borderWidth:1,borderColor:'rgba(243,211,153,.25)',gap:8},
 dismiss:{position:'absolute',top:3,right:3,zIndex:1,width:34,height:34,alignItems:'center',justifyContent:'center'},
 profile:{alignItems:'center',gap:8,paddingTop:10},name:{color:'#F8FAFF',fontSize:14,lineHeight:18,fontWeight:'800',textAlign:'center',minHeight:36},
 action:{minHeight:42,borderRadius:11,backgroundColor:'#65D8CC',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},
 actionText:{color:'#061529',fontSize:13,fontWeight:'800'},done:{backgroundColor:'#243B59'},doneText:{color:'#F3D399'},error:{color:'#FFD0C6',fontSize:11}
});

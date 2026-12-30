import React,{useCallback,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {router,useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {useAuth} from '@/providers/AuthProvider';
type Event={kind:'flash'|'arena';live:boolean;state:string;starts_at:string};
export default function BuklodBibleEventsHomeCard(){
 const [event,setEvent]=useState<Event|null>(null);
 useFocusEffect(useCallback(()=>{
  let mounted=true;
  void (async()=>{
   const {data,error}=await (supabase as any).rpc('get_my_buklod_bible_events_v4');
   if(!mounted||error)return;
   const upcoming=(data?.events||[] as Event[]).filter((e:Event)=>e.state==='scheduled')
    .sort((a:Event,b:Event)=>Number(b.live)-Number(a.live)||
      new Date(a.starts_at).getTime()-new Date(b.starts_at).getTime());
   setEvent(upcoming[0]||null);
  })();
  return ()=>{mounted=false;};
 },[]));
 return <View style={{gap:6}}>
  {Date.now() >= Date.parse('2026-12-30T00:00:00+08:00') && Date.now() < Date.parse('2027-03-01T00:00:00+08:00') ? <BibleMonthEntry /> : null}
  {Date.now() >= Date.parse('2026-12-30T00:00:00+08:00') && Date.now() < Date.parse('2027-08-01T00:00:00+08:00') ? <MzbAnniversaryEntry /> : null}
  <Pressable accessibilityRole="button" accessibilityLabel="Open Flash and Monthly Bible Arena"
   style={s.card} onPress={()=>router.push('/faith/bible-events' as any)}>
  <MaterialCommunityIcons name={event?.live?'lightning-bolt':'trophy-award'} size={25} color="#F6D98A"/>
  <View style={s.text}><Text style={s.heading}>{event?.live?'LIVE BIBLE CHALLENGE':event?'UPCOMING BIBLE CHALLENGE':'BIBLE CHALLENGES'}</Text>
   <Text style={s.note}>{event?'Join or follow this event':'Flash Bible Challenge & Monthly Bible Arena · Bonus BP'}</Text>
  </View>
  <MaterialCommunityIcons name="chevron-right" size={20} color="#F6D98A"/>
 </Pressable></View>;
}
export function BibleMonthEntry(){
 return <Pressable accessibilityRole="button" accessibilityLabel="Open BUKLOD Bible Month 2027 standings and prizes" style={[s.card,{backgroundColor:'#174D38'}]} onPress={()=>router.push('/faith/bible-month' as any)}>
  <MaterialCommunityIcons name="trophy-award" size={25} color="#F6D98A"/>
  <View style={s.text}><Text style={s.heading}>BUKLOD BIBLE MONTH 2027</Text><Text style={s.note}>Jan 1–31 · ₱3,100 prize pool · View standings & winners</Text></View>
  <MaterialCommunityIcons name="chevron-right" size={20} color="#F6D98A"/>
 </Pressable>;
}
const s=StyleSheet.create({card:{backgroundColor:'#234B68',padding:12,borderRadius:13,flexDirection:'row',alignItems:'center',gap:9},
 text:{flex:1,gap:3},heading:{color:'#FFEEB3',fontWeight:'900',fontSize:13},note:{color:'#E3EDF4',fontSize:11}});


let mzbPublicStatus:{active:boolean;checkedAt:number}|null=null;
let mzbStatusRequest:Promise<boolean>|null=null;
async function getMzbPublicStatus(){
 if(mzbPublicStatus && Date.now()-mzbPublicStatus.checkedAt<300000)return mzbPublicStatus.active;
 if(mzbStatusRequest)return mzbStatusRequest;
 mzbStatusRequest=(async()=>{
  try{
   const {data,error}=await (supabase as any).rpc('get_mzb_anniversary_2027_status_v1');
   if(error)throw error;
   mzbPublicStatus={active:data===true,checkedAt:Date.now()};
   return mzbPublicStatus.active;
  }catch{mzbPublicStatus={active:false,checkedAt:Date.now()};return false;}
  finally{mzbStatusRequest=null;}
 })();
 return mzbStatusRequest;
}
export function MzbAnniversaryEntry(){
 const {user,hasRole}=useAuth();
 const admin=hasRole('system_admin');
 const uid=user?.id;
 const [visible,setVisible]=useState<{owner:string;active:boolean}|null>(null);
 useFocusEffect(useCallback(()=>{
  let current=true;
  if(uid&&!admin)void getMzbPublicStatus().then(active=>{if(current)setVisible({owner:uid,active});});
  return()=>{current=false;};
 },[uid,admin]));
 if(!uid||(!admin&&!(visible&&visible.owner===uid&&visible.active)))return null;
 return <Pressable accessibilityRole="button" accessibilityLabel="Open MZB Anniversary Giveaway mechanics" style={[s.card,{backgroundColor:'#254E48'}]} onPress={()=>router.push('/events/mzb-anniversary' as any)}>
  <MaterialCommunityIcons name="gift-outline" size={25} color="#F6D98A"/>
  <View style={s.text}><Text style={s.heading}>MZB ANNIVERSARY GIVEAWAY 2027</Text><Text style={s.note}>June 12 · Free giveaway · View mechanics</Text></View>
  <MaterialCommunityIcons name="chevron-right" size={20} color="#F6D98A"/>
 </Pressable>;
}

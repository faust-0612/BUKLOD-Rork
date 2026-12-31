import React,{useCallback,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {router,useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {PLANNED_MZB_PRIZE} from '@/lib/mzbAnniversaryPrize';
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
  <BuklodSeasonalEventsHomeCards />
  <Pressable accessibilityRole="button" accessibilityLabel="Open Flash and Monthly Bible Arena"
   style={s.card} onPress={()=>router.push('/faith/bible-events' as any)}>
  <MaterialCommunityIcons name={event?.live?'lightning-bolt':'trophy-award'} size={25} color="#F6D98A"/>
  <View style={s.text}><Text style={s.heading}>{event?.live?'LIVE BIBLE CHALLENGE':event?'UPCOMING BIBLE CHALLENGE':'BIBLE CHALLENGES'}</Text>
   <Text style={s.note}>{event?'Join or follow this event':'Flash Bible Challenge & Monthly Bible Arena · Bonus BP'}</Text>
  </View>
  <MaterialCommunityIcons name="chevron-right" size={20} color="#F6D98A"/>
 </Pressable></View>;
}
// Shared canonical Home entry, independent of the legacy Flash/Arena RPC.
export function BuklodSeasonalEventsHomeCards(){
 const now=Date.now();
 const start=Date.parse('2026-12-30T00:00:00+08:00');
 const showBible=now>=start&&now<Date.parse('2027-03-01T00:00:00+08:00');
 const showMzb=now>=start&&now<Date.parse('2027-08-01T00:00:00+08:00');
 if(!showBible&&!showMzb)return null;
 return <View style={{gap:6}}>
  {showBible?<BibleMonthEntry />:null}
  {showMzb?<MzbAnniversaryEntry />:null}
 </View>;
}
export function BibleMonthEntry(){
 return <Pressable accessibilityRole="button" accessibilityLabel="Open BUKLOD Bible Month 2027 standings and prizes" style={[s.card,{backgroundColor:'#174D38'}]} onPress={()=>router.push('/faith/bible-month' as any)}>
  <MaterialCommunityIcons name="trophy-award" size={25} color="#F6D98A"/>
  <View style={s.text}><Text style={s.heading}>BUKLOD BIBLE MONTH 2027</Text><Text style={s.note}>Jan 1–31 · Planned ₱3,100 prize pool · View details</Text></View>
  <MaterialCommunityIcons name="chevron-right" size={20} color="#F6D98A"/>
 </Pressable>;
}
const s=StyleSheet.create({card:{backgroundColor:'#234B68',padding:12,borderRadius:13,flexDirection:'row',alignItems:'center',gap:9},
 prize:{fontSize:14,lineHeight:19,fontWeight:'700',color:'#FFFFFF'},
 text:{flex:1,gap:3},heading:{color:'#FFEEB3',fontWeight:'900',fontSize:13},note:{color:'#E3EDF4',fontSize:11}});


// The public entry is always discoverable in season; opening the event
// reads authoritative status. No Home request and no premature enrollment.
export function MzbAnniversaryEntry(){
 return <Pressable accessibilityRole="button" accessibilityLabel={`Open MZB Anniversary Giveaway mechanics. Planned grand prize, ${PLANNED_MZB_PRIZE}.`} style={[s.card,{backgroundColor:'#254E48'}]} onPress={()=>router.push('/events/mzb-anniversary' as any)}>
  <MaterialCommunityIcons name="gift-outline" size={25} color="#F6D98A"/>
  <View style={s.text}><Text style={s.heading}>MZB ANNIVERSARY GIVEAWAY 2027</Text>
   <Text style={s.prize}>Planned grand prize · {PLANNED_MZB_PRIZE}</Text><Text style={s.note}>June 12 · View status & mechanics</Text></View>
  <MaterialCommunityIcons name="chevron-right" size={20} color="#F6D98A"/>
 </Pressable>;
}

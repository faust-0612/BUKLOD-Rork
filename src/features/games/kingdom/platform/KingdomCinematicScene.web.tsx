/** Lightweight browser game reactions, no native graphics dependency. */
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,AppState,StyleSheet,Text,View} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {getKingdomCinematicScene} from './KingdomCinematicScenes';
import {subscribeBuklodGameCharacterMotion} from '@/features/games/runtime/characterMotionBus';
export default function KingdomCinematicSceneWeb({gameId,compact=false}:{gameId:string;compact?:boolean}){
 const profile=getKingdomCinematicScene(gameId);
 const [focused,setFocused]=useState(false),[foreground,setForeground]=useState(AppState.currentState==='active'),[reduced,setReduced]=useState(true);
 const [reaction,setReaction]=useState('');
 const scale=useRef(new Animated.Value(1)).current,offset=useRef(new Animated.Value(0)).current;
 useFocusEffect(useCallback(()=>{setFocused(true);return ()=>setFocused(false);},[]));
 useEffect(()=>{let live=true;void AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(live)setReduced(v);}).catch(()=>undefined);const a=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced),b=AppState.addEventListener('change',v=>setForeground(v==='active'));return ()=>{live=false;a.remove();b.remove();};},[]);
 useEffect(()=>{
  scale.stopAnimation();offset.stopAnimation();scale.setValue(1);offset.setValue(0);setReaction('');
  if(!focused||!foreground||reduced||!profile)return;
  const stop=subscribeBuklodGameCharacterMotion(event=>{
   if(!['move','collect','impact','success','failure','unlock'].includes(event.type))return;
   setReaction(event.type);scale.stopAnimation();offset.stopAnimation();
   scale.setValue(event.type==='success'||event.type==='unlock'?1.2:.88);
   offset.setValue(event.type==='impact'||event.type==='failure'?6:-5);
   Animated.parallel([Animated.spring(scale,{toValue:1,useNativeDriver:false,isInteraction:false}),Animated.timing(offset,{toValue:0,duration:280,useNativeDriver:false,isInteraction:false})]).start();
  });
  return ()=>{stop();scale.stopAnimation();offset.stopAnimation();};
 },[focused,foreground,reduced,profile,scale,offset]);
 if(!profile||compact)return null;
 return <View pointerEvents="none" style={[s.panel,{borderColor:profile.accent}]}>
  <Animated.View style={{transform:[{scale},{translateX:offset}]}}><Text style={s.glyph}>{profile.glyph}</Text></Animated.View>
  <View style={{flex:1}}><Text style={s.title}>{profile.title}</Text><Text style={s.label}>{reaction==='success'?'MISSION COMPLETE':reaction==='unlock'?'UNLOCKED':reaction==='collect'?'COLLECTED':reaction==='failure'?'TRY AGAIN':'READY FOR ADVENTURE'}</Text></View>
 </View>;
}
const s=StyleSheet.create({panel:{minHeight:62,flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderRadius:12,backgroundColor:'#233c48',padding:10},glyph:{fontSize:32},title:{fontSize:14,fontWeight:'900',color:'#fff0cf'},label:{fontSize:10,fontWeight:'800',color:'#c9ddcb'}});

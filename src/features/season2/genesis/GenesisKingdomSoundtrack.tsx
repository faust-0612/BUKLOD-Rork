import React,{useCallback,useEffect,useState} from 'react';
import {AppState,Pressable,Text,StyleSheet,View} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {createAudioPlayer,setAudioModeAsync} from 'expo-audio';
import {getBuklodSoundSettings,isBuklodGameSoundEnabled,getBuklodGameSoundVolume} from '@/lib/buklodSounds';
import {isBuklodPttVoiceActive,subscribeBuklodAudioFocus,subscribeBuklodPttVoiceActivity} from '@/lib/buklodAudioFocus';
import {GENESIS_PALETTE,isGenesisPreviewBuild} from './genesisContract';

// Existing CC0 recordings. No preview host, network or gameplay SFX prewarming.
const TRACKS={
 kingdom:{source:require('../../../../assets/sounds/kingdom-premium/kingdom-theme.ogg'),credit:'Treasure Hunter · TAD (Tad Miller) · CC0'},
 village:{source:require('../../../../assets/sounds/kingdom-premium/kingdom-village.ogg'),credit:'Medieval: Rejoicing · RandomMind · CC0'},
};
export default function GenesisKingdomSoundtrack({realm}:{realm:keyof typeof TRACKS}){
 const [focused,setFocused]=useState(false);
 const [enabled,setEnabled]=useState(false);
 const [status,setStatus]=useState('Off');
 useFocusEffect(useCallback(()=>{setFocused(true);return()=>{setFocused(false);setEnabled(false);};},[]));
 useEffect(()=>{
  if(!enabled||!focused||!isGenesisPreviewBuild())return;
  let active=true,started=false;
  let player:ReturnType<typeof createAudioPlayer>|null=null;
  let ready:{remove:()=>void}|null=null;
  let timeout:ReturnType<typeof setTimeout>|null=null;
  function release(){
   active=false;
   if(timeout!==null)clearTimeout(timeout);
   ready?.remove();ready=null;
   const current=player;player=null;
   try{current?.pause();}catch{}
   try{current?.remove();}catch{}
  }
  function stop(message:string){
   if(!active)return;
   release();
   setStatus(message);
   setEnabled(false);
  }
  const other=subscribeBuklodAudioFocus(()=>stop('Paused for other media'));
  const ptt=subscribeBuklodPttVoiceActivity(voice=>{if(voice)stop('Paused for PTT');});
  const app=AppState.addEventListener('change',state=>{if(state!=='active')stop('Off');});
  function permitted(){return active&&AppState.currentState==='active'&&!isBuklodPttVoiceActive()&&isBuklodGameSoundEnabled();}
  function maybePlay(){
   if(!active||!player)return;
   if(!permitted()){stop('Paused by sound settings or call');return;}
   if(!started&&player.isLoaded){
    try{started=true;if(timeout!==null){clearTimeout(timeout);timeout=null;}player.play();setStatus('Playing');}catch{stop('Audio unavailable');}
   }
  }
  async function init(){
   try{
    if(!active)return;
    await getBuklodSoundSettings();
    if(!permitted()){stop('Paused by sound settings or call');return;}
    // Explicit user action only. Mix mode cannot take exclusive Android audio focus.
    // Never toggle global audio activation, change microphone routing or request focus.
    await setAudioModeAsync({playsInSilentMode:true,interruptionMode:'mixWithOthers'});
    if(!permitted()){stop('Paused by sound settings or call');return;}
    player=createAudioPlayer(TRACKS[realm].source,{updateInterval:1000});
    player.loop=true;
    player.volume=Math.min(.14,getBuklodGameSoundVolume()*.45);
    timeout=setTimeout(()=>stop('Audio unavailable'),8000);
    ready=player.addListener('playbackStatusUpdate',()=>maybePlay());
    maybePlay();
   }catch{stop('Audio unavailable');}
  }
  void init();
  return()=>{other();ptt();app.remove();release();};
 },[enabled,focused,realm]);
 const toggle=()=>{
  if(enabled){setEnabled(false);setStatus('Off');return;}
  if(isBuklodPttVoiceActive()){setStatus('Paused for PTT');return;}
  setStatus('Loading');setEnabled(true);
 };
 return <View style={styles.wrap}>
  <Pressable accessibilityRole="switch" accessibilityState={{checked:enabled}} accessibilityLabel="Kingdom soundtrack" onPress={toggle} style={styles.button}>
   <MaterialCommunityIcons name={enabled?'music-note':'music-note-off'} size={23} color={GENESIS_PALETTE.gold}/>
   <Text style={styles.label}>Kingdom soundtrack · {status}</Text>
  </Pressable>
  <Text style={styles.credit}>{TRACKS[realm].credit}</Text>
 </View>;
}
const styles=StyleSheet.create({
 wrap:{borderRadius:14,paddingHorizontal:12,backgroundColor:GENESIS_PALETTE.surface,paddingBottom:8},
 button:{minHeight:48,flexDirection:'row',alignItems:'center',gap:8},
 label:{color:GENESIS_PALETTE.textOnDark,fontWeight:'800',flexShrink:1},
 credit:{color:'#B9CCE2',fontSize:10},
});

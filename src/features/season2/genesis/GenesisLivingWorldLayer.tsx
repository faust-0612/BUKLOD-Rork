import React,{memo,useCallback,useEffect,useMemo,useState} from 'react';
import {AccessibilityInfo,AppState,Image,StyleSheet,View,type ImageSourcePropType} from 'react-native';
import {useFocusEffect} from 'expo-router';
import {isGenesisPreviewBuild,resolveGenesisMotion,type GenesisSurface} from './genesisContract';
import {getGenesisDeviceQuality} from './genesisDeviceQuality';
import {isBuklodPttVoiceActive,subscribeBuklodPttVoiceActivity} from '@/lib/buklodAudioFocus';
import {livingBudget,sampleWorld,type LivingActor} from './genesisLivingWorld.mjs';

// Explicit offline bundle map: no user URLs and no implied character rig.
// Approved atlas imports extend this map only after asset review and checksum validation.
const SOURCES:Readonly<Record<string,ImageSourcePropType>>=Object.freeze({
 'kenney-flare-01':require('../../../../assets/season2/genesis/particles/kenney-flare-01.webp'),
});
const LIGHTS:readonly LivingActor[]=[
  {
    "id": "light-a",
    "assetId": "kenney-flare-01",
    "offsetMs": 0,
    "size": 34,
    "opacity": 0.38,
    "path": [
      {
        "x": 0.16,
        "y": 0.34,
        "ms": 3500
      },
      {
        "x": 0.64,
        "y": 0.22,
        "ms": 4800
      },
      {
        "x": 0.83,
        "y": 0.66,
        "ms": 4300
      }
    ],
    "clip": {
      "columns": 1,
      "rows": 1,
      "frames": 1,
      "fps": 1
    }
  },
  {
    "id": "light-b",
    "assetId": "kenney-flare-01",
    "offsetMs": 4200,
    "size": 24,
    "opacity": 0.28,
    "path": [
      {
        "x": 0.16,
        "y": 0.34,
        "ms": 3500
      },
      {
        "x": 0.64,
        "y": 0.22,
        "ms": 4800
      },
      {
        "x": 0.83,
        "y": 0.66,
        "ms": 4300
      }
    ],
    "clip": {
      "columns": 1,
      "rows": 1,
      "frames": 1,
      "fps": 1
    }
  },
  {
    "id": "light-c",
    "assetId": "kenney-flare-01",
    "offsetMs": 8100,
    "size": 18,
    "opacity": 0.24,
    "path": [
      {
        "x": 0.16,
        "y": 0.34,
        "ms": 3500
      },
      {
        "x": 0.64,
        "y": 0.22,
        "ms": 4800
      },
      {
        "x": 0.83,
        "y": 0.66,
        "ms": 4300
      }
    ],
    "clip": {
      "columns": 1,
      "rows": 1,
      "frames": 1,
      "fps": 1
    }
  }
];
const actorMap=new Map(LIGHTS.map(a=>[a.id,a]));
type Props={active?:boolean;surface?:GenesisSurface;boundedHeight?:number};
/** Decorative only, a bounded shared clock per visible scene, with no audio or touch authority. */
function GenesisLivingWorldLayer({active=true,surface='home',boundedHeight}:Props){
 const quality=getGenesisDeviceQuality(surface);
 const [focused,setFocused]=useState(false);
 const [foreground,setForeground]=useState(AppState.currentState==='active');
 const [reduced,setReduced]=useState(true); // fail closed until OS preference is known
 const [voice,setVoice]=useState(isBuklodPttVoiceActive);
 const [time,setTime]=useState(0);
 useFocusEffect(useCallback(()=>{setFocused(true);return()=>setFocused(false);},[]));
 useEffect(()=>{
  let mounted=true,changed=false;
  const accessibility=AccessibilityInfo.addEventListener('reduceMotionChanged',v=>{changed=true;setReduced(Boolean(v));});
  void AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(mounted&&!changed)setReduced(Boolean(v));}).catch(()=>{});
  const app=AppState.addEventListener('change',v=>setForeground(v==='active'));
  const ptt=subscribeBuklodPttVoiceActivity(setVoice);
  return()=>{mounted=false;accessibility.remove();app.remove();ptt();};
 },[]);
 const run=isGenesisPreviewBuild()&&resolveGenesisMotion({surface,quality,focused:active&&focused,appActive:foreground,reducedMotion:reduced,callActive:voice}).ambient;
 const budget=livingBudget(quality);
 useEffect(()=>{
  if(!run||!budget.fps){setTime(0);return;}
  const start=performance.now();
  const timer=setInterval(()=>setTime(Math.max(0,performance.now()-start)),Math.round(1000/budget.fps));
  return()=>clearInterval(timer);
 },[run,budget.fps]);
 const samples=useMemo(()=>run?sampleWorld(LIGHTS,time,quality):[],[run,time,quality]);
 if(!run)return null;
 return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
   style={[StyleSheet.absoluteFill,{overflow:'hidden'},boundedHeight===undefined?null:{bottom:undefined,height:boundedHeight}]}>
  {samples.map(sample=>{
   const actor=actorMap.get(sample.id),source=actor&&SOURCES[actor.assetId];
   if(!actor||!source)return null;
   const {size,clip,opacity}=actor;
   return <View key={sample.id} style={{position:'absolute',left:`${sample.x*100}%`,top:`${sample.y*100}%`,width:size,height:size,opacity,
      overflow:'hidden',transform:[{translateX:-size/2},{translateY:-size},{scaleX:sample.flip?-1:1}]}}>
     <Image source={source} fadeDuration={0} resizeMode="stretch" style={{position:'absolute',width:size*clip.columns,height:size*clip.rows,left:-size*sample.column,top:-size*sample.row}}/>
    </View>;
  })}
 </View>;
}
export default memo(GenesisLivingWorldLayer);

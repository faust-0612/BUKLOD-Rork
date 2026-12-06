import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Platform, View } from 'react-native';
import Svg, { Defs, RadialGradient, LinearGradient, Stop, Ellipse, Circle, Path, G } from 'react-native-svg';
import type { BuklodPostMotionPreset } from '@/lib/buklodPostCreatives';

// Layered vector sprites, animated by one clock per visible card. No media
// downloads, video export, per-frame JS state or new native dependencies.
type Props = { preset:BuklodPostMotionPreset; children:ReactNode; active?:boolean };
const AMBIENT=new Set<BuklodPostMotionPreset>([
  'rain','storm','snow','mist','sparkles','fireflies','petals','sunrays',
  'dust','bokeh','stars','autumn','underwater',
]);
const PARTICLES=Array.from({length:36},(_,i)=>({
  x:(i*37+7)%97,y:(i*29+11)%87,scale:.62+((i*13)%9)/10,
  phase:(((i*17+3)%37)+.5)/37, depth:i%3,
}));
const KEYS=[0,.125,.25,.375,.5,.625,.75,.875,1];
const TAU=Math.PI*2;

function Sprite({preset,id,tint,depth}:{preset:BuklodPostMotionPreset;id:string;tint:string;depth:number}){
  const glow=id+'g', streak=id+'s';
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        <RadialGradient id={glow} cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor={tint} stopOpacity=".88"/>
          <Stop offset=".22" stopColor={tint} stopOpacity=".45"/>
          <Stop offset=".62" stopColor={tint} stopOpacity=".13"/>
          <Stop offset="1" stopColor={tint} stopOpacity="0"/>
        </RadialGradient>
        <LinearGradient id={streak} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={tint} stopOpacity="0"/>
          <Stop offset=".66" stopColor={tint} stopOpacity=".42"/>
          <Stop offset="1" stopColor="#ffffff" stopOpacity=".88"/>
        </LinearGradient>
      </Defs>
      {preset==='rain'||preset==='storm' ? (
        <Path d="M48 0 L54 0 L57 88 Q53 100 49 100 Q44 100 44 88 Z" fill={'url(#'+streak+')'}/>
      ):preset==='mist'?(
        <G><Ellipse cx="50" cy="55" rx="50" ry="43" fill={'url(#'+glow+')'}/>
          <Ellipse cx="34" cy="43" rx="33" ry="24" fill={'url(#'+glow+')'} opacity=".55"/>
          <Ellipse cx="68" cy="65" rx="30" ry="25" fill={'url(#'+glow+')'} opacity=".48"/></G>
      ):preset==='sunrays'?(
        <G><Path d="M43 0 L57 0 L100 100 L0 100 Z" fill={'url(#'+streak+')'} opacity=".34"/>
          <Path d="M48 0 L52 0 L73 100 L27 100 Z" fill={'url(#'+streak+')'} opacity=".55"/></G>
      ):preset==='petals'?(
        <G><Path d="M50 93 C12 64 9 23 30 12 Q49 -1 60 24 Q84 8 91 35 Q96 66 50 93 Z" fill={tint}/>
          <Path d="M50 91 Q54 54 67 31" stroke="#fff1f5" strokeWidth="4" fill="none" opacity=".7"/></G>
      ):preset==='autumn'?(
        <G><Path d="M50 5 L62 27 L78 21 L74 42 L96 49 L78 65 L82 80 L58 83 L50 98 L42 83 L18 80 L22 65 L4 49 L26 42 L22 21 L38 27 Z" fill={tint}/>
          <Path d="M50 12 L50 94 M50 57 L26 40 M50 68 L77 48" fill="none" stroke="#8d461c" strokeWidth="3" opacity=".8"/></G>
      ):preset==='underwater'?(
        <G><Circle cx="50" cy="50" r="43" fill={'url(#'+glow+')'} opacity=".4"/>
          <Circle cx="50" cy="50" r="35" fill="none" stroke={tint} strokeWidth="4" opacity=".8"/>
          <Path d="M24 43 Q29 26 46 24" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" fill="none" opacity=".85"/></G>
      ):preset==='snow'?(
        <G><Circle cx="50" cy="50" r="48" fill={'url(#'+glow+')'}/>
          {depth===2?<Path d="M50 17 L50 83 M17 50 L83 50 M27 27 L73 73 M73 27 L27 73" stroke="#fff" strokeWidth="5" strokeLinecap="round"/>:<Circle cx="50" cy="50" r="24" fill="#fff"/>}</G>
      ):preset==='sparkles'||preset==='stars'?(
        <G><Circle cx="50" cy="50" r="50" fill={'url(#'+glow+')'}/>
          <Path d="M50 7 Q55 44 93 50 Q55 56 50 93 Q45 56 7 50 Q45 44 50 7 Z" fill={tint}/>
          <Circle cx="50" cy="50" r="7" fill="#fff"/></G>
      ):preset==='bokeh'?(
        <G><Circle cx="50" cy="50" r="50" fill={'url(#'+glow+')'}/>
          <Circle cx="50" cy="50" r="33" fill={tint} opacity=".17"/>
          <Circle cx="50" cy="50" r="35" stroke={tint} strokeWidth="2" fill="none" opacity=".25"/></G>
      ):(
        <G><Circle cx="50" cy="50" r="50" fill={'url(#'+glow+')'}/>
          <Circle cx="50" cy="50" r={preset==='fireflies'?9:5} fill={tint}/>
          {preset==='fireflies'&&<Circle cx="50" cy="50" r="3.5" fill="#fffde4"/>}</G>
      )}
    </Svg>
  );
}

export default function BuklodPostMotion({preset,children,active=true}:Props){
  const progress=useRef(new Animated.Value(0)).current;
  const gradientId='postmotion'+useId().replace(/[^a-zA-Z0-9]/g,'');
  const [reduceMotion,setReduceMotion]=useState(false);
  const [canvasHeight,setCanvasHeight]=useState(260);
  const [appActive,setAppActive]=useState(Platform.OS==='web'||AppState.currentState==='active');
  useEffect(()=>{
    let mounted=true;
    void AccessibilityInfo.isReduceMotionEnabled().then(v=>{
      if(mounted)setReduceMotion(Boolean(v));
    }).catch(()=>undefined);
    const accessibility=AccessibilityInfo.addEventListener?.('reduceMotionChanged',setReduceMotion);
    const app=AppState.addEventListener('change',state=>setAppActive(state==='active'));
    return ()=>{mounted=false;accessibility?.remove?.();app.remove();};
  },[]);
  const running=active&&appActive&&!reduceMotion&&preset!=='none';
  useEffect(()=>{
    progress.stopAnimation();
    progress.setValue(0);
    if(!running)return;
    const weather=preset==='rain'||preset==='storm';
    const ambiance=AMBIENT.has(preset);
    const config={duration:preset==='storm'?1600:weather?2700:preset==='snow'?9500:ambiance?8500:5200,
      easing:ambiance?Easing.linear:Easing.inOut(Easing.sin),
      useNativeDriver:Platform.OS!=='web',isInteraction:false};
    const animation=Animated.loop(ambiance
      ?Animated.timing(progress,{...config,toValue:1})
      :Animated.sequence([
        Animated.timing(progress,{...config,toValue:1}),
        Animated.timing(progress,{...config,toValue:0}),
      ]));
    animation.start();
    return ()=>animation.stop();
  },[running,preset,progress]);
  if(preset==='none')return <>{children}</>;
  const scale=progress.interpolate({inputRange:[0,1],outputRange:[1,1.085]});
  const x=progress.interpolate({inputRange:[0,1],outputRange:[-7,7]});
  const y=progress.interpolate({inputRange:[0,1],outputRange:[-5,5]});
  const opacity=progress.interpolate({inputRange:[0,1],outputRange:[1,.82]});
  const motionStyle=preset==='zoom'?{transform:[{scale}]}:
    preset==='pan'?{transform:[{scale:1.085},{translateX:x}]}:
    preset==='float'?{transform:[{scale:1.06},{translateY:y}]}:
    preset==='fade'?{opacity}:{};
  const weather=preset==='rain'||preset==='storm';
  const falling=weather||preset==='snow'||preset==='petals'||preset==='autumn';
  const rising=preset==='underwater';
  const count=preset==='storm'?24:weather?18:preset==='sunrays'?4:preset==='mist'?4:preset==='snow'?18:12;
  const tint=weather?'#cbe8ff':preset==='snow'?'#ffffff':
    preset==='fireflies'?'#e8ff86':preset==='petals'?'#ffb5cf':
    preset==='sunrays'?'#ffe9b0':preset==='dust'?'#f6d7a2':
    preset==='bokeh'?'#ffd894':preset==='stars'?'#f2f6ff':
    preset==='autumn'?'#ed9c41':preset==='underwater'?'#a3ebf5':
    preset==='mist'?'#e6edf2':'#fff4ce';
  return (
    <View onLayout={AMBIENT.has(preset)?event=>{
      const height=Math.round(event.nativeEvent.layout.height);
      if(Number.isFinite(height)&&height>0)
        setCanvasHeight(old=>Math.abs(old-height)>6?height:old);
    }:undefined} style={{position:'relative',overflow:'hidden',borderRadius:12}}>
      <Animated.View style={!running ? {} : motionStyle}>{children}</Animated.View>
      {AMBIENT.has(preset)&&running&&(
        <View pointerEvents="none" accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{position:'absolute',left:0,right:0,top:0,bottom:0,overflow:'hidden'}}>
          {PARTICLES.slice(0,count).map((p,i)=>{
            const depth=.65+p.depth*.19;
            const phased=KEYS.map(k=>Math.sin(TAU*(k+p.phase)));
            const cos=KEYS.map(k=>Math.cos(TAU*(k+p.phase)));
            const flow=preset==='mist'||preset==='sunrays';
            const size=preset==='fireflies'?30:preset==='sparkles'||preset==='stars'?25:
              preset==='bokeh'?48:preset==='snow'?12:preset==='dust'?12:
              preset==='underwater'?23:preset==='petals'?20:24;
            const w=weather?(preset==='storm'?5:4):size*p.scale*depth;
            const h=weather?(preset==='storm'?60:42)*depth:size*p.scale*depth;
            const drift=progress.interpolate({inputRange:KEYS,
              outputRange:phased.map(v=>v*(preset==='fireflies'?20:weather?9:flow?34:14)*depth)});
            // Each moving particle starts in a different phase. Its reset is
            // outside the clipped photo; the other particles keep moving.
            const split=1-p.phase;
            const travel=canvasHeight+80;
            const edge=falling?-80:travel;
            const end=falling?travel:-80;
            const at=(q:number)=>edge+(end-edge)*q;
            const vertical=falling||rising?progress.interpolate({
              inputRange:[0,split-.0001,split,1],
              outputRange:[at(p.phase),end,edge,at(p.phase)],
            }):progress.interpolate({inputRange:KEYS,outputRange:cos.map(v=>v*(preset==='fireflies'?24:flow?12:8)*depth)});
            const pulse=progress.interpolate({inputRange:KEYS,
              outputRange:phased.map(v=>preset==='fireflies'?.18+.76*Math.pow((v+1)/2,2):
                preset==='sparkles'||preset==='stars'?.08+.84*Math.pow((v+1)/2,3):
                flow?.08+.15*(v+1)/2:preset==='bokeh'?.12+.29*(v+1)/2:
                weather?.45+.30*(v+1)/2:.32+.48*(v+1)/2)});
            const rotation=progress.interpolate({inputRange:KEYS,
              outputRange:phased.map(v=>((weather?17:preset==='sunrays'?20:preset==='autumn'?45:0)+v*(weather?2:flow?5:35))+'deg')});
            return (
              <Animated.View key={i} style={{
                position:'absolute',
                left:flow?(preset==='mist'?(-25+(i%2)*42)+'%':(i*24-20)+'%') as `${number}%`:(p.x+'%') as `${number}%`,
                top:falling||rising?0:flow?(preset==='mist'?(18+i*19)+'%':'-18%') as `${number}%`:(p.y+'%') as `${number}%`,
                width:flow?(preset==='mist'?'105%':'48%'):w,
                height:flow?(preset==='mist'?Math.max(80,canvasHeight*.38):canvasHeight*1.4):h,
                opacity:pulse,
                transform:[{translateY:vertical},{translateX:drift},{rotate:rotation}],
              }}>
                <Sprite preset={preset} id={gradientId+i} tint={tint} depth={p.depth}/>
              </Animated.View>
            );
          })}
          {preset==='storm'&&(
            <Animated.View style={{position:'absolute',left:0,right:0,top:0,bottom:0,
              backgroundColor:'#d9ebff',
              opacity:progress.interpolate({inputRange:[0,.48,.50,.52,1],
                outputRange:[0,0,.10,0,0]})}}/>
          )}
        </View>
      )}
    </View>
  );
}

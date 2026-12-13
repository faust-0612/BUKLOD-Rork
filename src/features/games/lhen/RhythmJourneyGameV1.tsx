import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useAuth} from '@/providers/AuthProvider';
import {playBuklodGameFeedback} from '../runtime/BuklodGameFeedback';
import type {BuklodGameResult} from '../types';
import {RHYTHM_TIERS,makeRhythmChart,judgeRhythmTiming} from './rhythmJourneyRules.mjs';
type Phase='ready'|'playing'|'paused'|'result';
type Hit='perfect'|'good'|'miss';
type Props={onFinish?:(result:BuklodGameResult)=>void};
const GAME_ID='lhen-rhythm-journey';
const clock=()=>typeof performance!=='undefined'?performance.now():Date.now();
const starsForScore=(score:number):1|2|3=>score>=2350?3:score>=1750?2:1;
export function RhythmJourneyGameV1({onFinish}:Props){
 const {user}=useAuth();
 const key=user?.id?'@buklod/kingdom/rhythm-difficulty-v1/'+user.id:'';
 const keyRef=useRef(key);keyRef.current=key;
 const unlockedRef=useRef(0),sessionOwner=useRef('');
 const [unlocked,setUnlocked]=useState(0),[loaded,setLoaded]=useState(false),[tier,setTier]=useState(0);
 const [phase,setPhase]=useState<Phase>('ready'),phaseRef=useRef<Phase>('ready');
 const [chart,setChart]=useState(()=>makeRhythmChart(0,1)),chartRef=useRef(chart);
 const [elapsed,setElapsed]=useState(0),[beatIndex,setBeatIndex]=useState(0),[score,setScore]=useState(0),[combo,setCombo]=useState(0),[hits,setHits]=useState<Hit[]>([]),[message,setMessage]=useState('Tap or hold the pulse on time.');
 const [won,setWon]=useState(false);
 const startRef=useRef(0),pauseRef=useRef(0),indexRef=useRef(0),scoreRef=useRef(0),comboRef=useRef(0),bestRef=useRef(0),hitsRef=useRef<Hit[]>([]),finished=useRef(false),tierRef=useRef(0),holding=useRef<{index:number;pressedAt:number}|null>(null);
 const change=(p:Phase)=>{phaseRef.current=p;setPhase(p);};
 useEffect(()=>{
  let live=true;change('ready');holding.current=null;setLoaded(false);unlockedRef.current=0;setUnlocked(0);setTier(0);setWon(false);
  if(!key){setLoaded(true);return;}
  void AsyncStorage.getItem(key).then(value=>{
   if(!live||keyRef.current!==key)return;
   const parsed=Number(value??0),saved=Number.isInteger(parsed)?Math.max(0,Math.min(2,parsed)):0;
   unlockedRef.current=saved;setUnlocked(saved);setTier(saved);setLoaded(true);
  }).catch(()=>{if(live&&keyRef.current===key){setLoaded(true);setMessage('Local progression unavailable; free practice remains playable.');}});
  return()=>{live=false;};
 },[key]);
 const finish=useCallback(()=>{
  if(finished.current||phaseRef.current!=='playing'||sessionOwner.current!==keyRef.current)return;
  finished.current=true;holding.current=null;
  const finalHits=hitsRef.current,accuracy=Math.round(finalHits.reduce((n,h)=>n+(h==='perfect'?100:h==='good'?72:0),0)/16);
  const adjusted=scoreRef.current+accuracy*6+bestRef.current*24;
  const success=finalHits.filter(h=>h==='miss').length<=7&&accuracy>=45;
  const stars=starsForScore(adjusted);setWon(success);setScore(adjusted);change('result');
  setMessage(success?'Performance complete at '+accuracy+'% accuracy.':'Keep practicing your timing. Replay this track to try again.');
  if(success){
   const next=Math.min(2,tierRef.current+1),owner=keyRef.current;
   const value=Math.max(unlockedRef.current,next);
   if(value>unlockedRef.current){
    unlockedRef.current=value;setUnlocked(value);
    if(owner)void AsyncStorage.setItem(owner,String(value)).catch(()=>{if(keyRef.current===owner)setMessage('Level unlocked for this session; local save failed.');});
   }
  }
  void playBuklodGameFeedback(success?'success':'failure');
  onFinish?.({gameId:GAME_ID,status:success?'won':'lost',score:adjusted,stars:success?stars:0,reward:{xp:success?130+stars*45:25,kingdomXp:success?58+stars*20:5,collectibleKey:success&&stars===3?'lhen-perfect-rhythm-note':undefined}});
 },[onFinish]);
 const record=useCallback((hit:Hit)=>{
  if(phaseRef.current!=='playing'||indexRef.current>=chartRef.current.length)return;
  const beat=chartRef.current[indexRef.current];holding.current=null;
  comboRef.current=hit==='miss'?0:comboRef.current+1;
  bestRef.current=Math.max(bestRef.current,comboRef.current);
  scoreRef.current+=(hit==='perfect'?190:hit==='good'?120:0)+(hit==='miss'?0:comboRef.current*12+(beat.accent?45:0));
  hitsRef.current=[...hitsRef.current,hit];indexRef.current++;
  setCombo(comboRef.current);setScore(scoreRef.current);setHits(hitsRef.current);setBeatIndex(Math.min(indexRef.current,15));
  setMessage(hit==='miss'?'Miss — recover on the next pulse.':hit.toUpperCase()+' • keep the flow');
  void playBuklodGameFeedback(hit==='miss'?'impact':'collect');
  if(indexRef.current===chartRef.current.length)finish();
 },[finish]);
 const flush=useCallback((now:number)=>{
  while(phaseRef.current==='playing'&&indexRef.current<chartRef.current.length){
   const beat=chartRef.current[indexRef.current],window=RHYTHM_TIERS[tierRef.current].good;
   if(now<=beat.time+(holding.current?.index===indexRef.current?beat.hold:0)+window)break;
   record('miss');
  }
 },[record]);
 useEffect(()=>{
  if(phase!=='playing')return;
  const timer=setInterval(()=>{if(phaseRef.current!=='playing')return;const now=clock()-startRef.current;setElapsed(now);flush(now);},32);
  return()=>clearInterval(timer);
 },[phase,flush]);
 const pause=useCallback(()=>{
  if(phaseRef.current!=='playing')return;
  pauseRef.current=clock();holding.current=null;change('paused');
 },[]);
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state!=='active')pause();});return()=>sub.remove();},[pause]);
 const start=(level=tier)=>{
  if(!loaded||level>unlockedRef.current)return;
  sessionOwner.current=keyRef.current;
  const next=makeRhythmChart(level,Math.floor(Math.random()*0x7fffffff)+1);
  chartRef.current=next;setChart(next);tierRef.current=level;setTier(level);holding.current=null;indexRef.current=0;scoreRef.current=0;comboRef.current=0;bestRef.current=0;hitsRef.current=[];finished.current=false;setWon(false);setElapsed(0);setBeatIndex(0);setScore(0);setCombo(0);setHits([]);startRef.current=clock();change('playing');setMessage('Tap on the pulse. For HOLD notes, release at the end of the hold.');
 };
 const pressIn=()=>{
  if(phaseRef.current!=='playing')return;
  const now=clock()-startRef.current;flush(now);
  if(phaseRef.current!=='playing')return;
  const beat=chartRef.current[indexRef.current],window=RHYTHM_TIERS[tierRef.current].good;
  if(!beat||holding.current||Math.abs(now-beat.time)>window)return;
  if(beat.hold){holding.current={index:indexRef.current,pressedAt:now};setMessage('HOLD • release at the end of the ring.');}
  else record(judgeRhythmTiming(tierRef.current,beat,now));
 };
 const release=()=>{
  const active=holding.current;
  if(phaseRef.current!=='playing'||!active||active.index!==indexRef.current)return;
  record(judgeRhythmTiming(tierRef.current,chartRef.current[active.index],active.pressedAt,clock()-startRef.current));
 };
 const current=chart[Math.min(beatIndex,chart.length-1)];
 const offset=elapsed-current.time,remainingHold=current.hold-offset;
 const proximity=Math.max(0,1-Math.abs(offset)/RHYTHM_TIERS[tier].gap);
 const accuracy=hits.length?Math.round(hits.reduce((n,h)=>n+(h==='perfect'?100:h==='good'?72:0),0)/hits.length):0;
 const progress=Math.min(100,Math.round(elapsed/(chart[chart.length-1].time+chart[chart.length-1].hold+200)*100));
 return <View style={s.shell}>
  <View style={s.header}><View><Text style={s.eyebrow}>LHEN • MUSIC & MISSION CITY</Text><Text style={s.title}>Rhythm Journey</Text></View><View style={s.scoreBox}><Text style={s.score}>{score}</Text><Text style={s.scoreLabel}>RHYTHM SCORE</Text></View></View>
  <Text style={s.message}>{message}</Text><View style={s.hud}><Text style={s.hudText}>{RHYTHM_TIERS[tier].name} • {tier+1}/3</Text><Text style={s.hudText}>Combo ×{combo}</Text><Text style={s.hudText}>Accuracy {accuracy}%</Text></View>
  <View style={s.progress}><View style={[s.progressFill,{width:`${progress}%`}]} /></View>
  {phase==='ready'?<View style={s.stage}><Text style={s.stageTitle}>Choose your rhythm level</Text><Text style={s.stageCopy}>Clear levels to unlock faster patterns and hold notes. Each replay has a fresh timing chart.</Text>
   {RHYTHM_TIERS.map((level,i)=><Pressable key={level.name} disabled={!loaded||i>unlocked} style={[s.primary,(!loaded||i>unlocked)&&{opacity:.45}]} onPress={()=>start(i)}><Text style={s.primaryText}>{level.name.toUpperCase()} {i>unlocked?' • LOCKED':''}</Text></Pressable>)}
  </View>:phase==='paused'?<View style={s.stage}><Text style={s.stageTitle}>Paused</Text><Pressable style={s.primary} onPress={()=>{startRef.current+=clock()-pauseRef.current;change('playing');}}><Text style={s.primaryText}>RESUME</Text></Pressable></View>:phase==='playing'?<View style={s.stage}>
   <Text style={s.stageKicker}>BEAT {beatIndex+1}/{chart.length} • {current.hold?'HOLD NOTE':'TAP NOTE'}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel={current.hold?'Hold then release pulse':'Tap pulse'} onPressIn={pressIn} onPress={release} style={s.rhythmField}>
    <View pointerEvents="none" style={[s.outerRing,{transform:[{scale:1+proximity*.25}],opacity:.35+proximity*.45}]} /><View pointerEvents="none" style={[s.midRing,{transform:[{scale:1+proximity*.12}],opacity:.35+proximity*.55}]} /><View pointerEvents="none" style={[s.core,current.accent&&s.coreAccent,{transform:[{scale:.82+proximity*.36}]}]} />
   </Pressable>
   <Text style={s.timing}>{current.hold&&offset>=0&&remainingHold>0?'RELEASE IN '+Math.round(remainingHold)+' ms':offset<0?Math.round(-offset)+' ms early':Math.round(offset)+' ms late'}</Text>
   <Pressable style={s.tapButton} onPressIn={pressIn} onPress={release}><Text style={s.tapText}>{current.hold?'HOLD & RELEASE':'TAP THE PULSE'}</Text></Pressable>
   <Pressable style={s.primary} onPress={pause}><Text style={s.primaryText}>PAUSE</Text></Pressable>
  </View>:<View style={s.stage}><Text style={s.stageKicker}>PERFORMANCE COMPLETE</Text><Text style={s.bigScore}>{score}</Text><Text style={s.stageCopy}>{message}</Text>{won&&tier<2?<Pressable style={s.primary} onPress={()=>start(tier+1)}><Text style={s.primaryText}>NEXT DIFFICULTY</Text></Pressable>:null}<Pressable style={s.primary} onPress={()=>start(tier)}><Text style={s.primaryText}>PLAY AGAIN</Text></Pressable><Pressable onPress={()=>change('ready')} style={s.primary}><Text style={s.primaryText}>LEVEL SELECT</Text></Pressable></View>}
 </View>;
}
const s=StyleSheet.create({shell:{width:'100%',maxWidth:900,alignSelf:'center',padding:16,gap:14},header:{flexDirection:'row',justifyContent:'space-between',gap:12},eyebrow:{color:'#e0acd8',fontSize:12,fontWeight:'900',letterSpacing:1},title:{color:'#fff3ff',fontSize:32,fontWeight:'900',marginTop:3},scoreBox:{alignItems:'flex-end'},score:{color:'#ffd3f4',fontSize:29,fontWeight:'900'},scoreLabel:{color:'#b78faf',fontSize:9,fontWeight:'900'},message:{color:'#ead9ea',lineHeight:21},hud:{flexDirection:'row',justifyContent:'space-between',gap:10,flexWrap:'wrap'},hudText:{color:'#d8bed7',fontWeight:'800',fontSize:12},progress:{height:6,borderRadius:99,overflow:'hidden',backgroundColor:'rgba(255,255,255,.08)'},progressFill:{height:'100%',backgroundColor:'#d681c0'},stage:{alignItems:'center',backgroundColor:'rgba(35,14,45,.82)',borderRadius:24,borderWidth:1,borderColor:'rgba(220,128,204,.22)',padding:28,gap:12},stageKicker:{color:'#dba5d2',fontSize:10,fontWeight:'900',letterSpacing:1},stageTitle:{color:'#fff',fontSize:27,fontWeight:'900',textAlign:'center'},stageCopy:{color:'#d7c4d7',lineHeight:21,textAlign:'center',maxWidth:620},primary:{backgroundColor:'#dc9ad0',borderRadius:14,paddingHorizontal:22,paddingVertical:14,marginTop:8},primaryText:{color:'#35152f',fontWeight:'900'},rhythmField:{width:260,height:260,alignItems:'center',justifyContent:'center',marginVertical:8},outerRing:{position:'absolute',width:235,height:235,borderRadius:118,borderWidth:4,borderColor:'#cc7cc2'},midRing:{position:'absolute',width:165,height:165,borderRadius:83,borderWidth:3,borderColor:'#efb9e5'},core:{width:78,height:78,borderRadius:39,backgroundColor:'#df8bd0',shadowColor:'#ffd8f4',shadowOpacity:.5,shadowRadius:18},coreAccent:{backgroundColor:'#ffd26c'},timing:{color:'#cbb1c9',fontSize:12,fontWeight:'800'},tapButton:{width:'100%',maxWidth:420,borderRadius:20,paddingVertical:22,alignItems:'center',backgroundColor:'#f2b9e6'},tapText:{color:'#3d1736',fontSize:18,fontWeight:'900',letterSpacing:1},bigScore:{color:'#ffd3f4',fontSize:58,fontWeight:'900'}});
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useAuth} from '@/providers/AuthProvider';
import {KINGDOM_SIMULATION_TIERS} from './simulationDifficulty.mjs';
const pending=new Map<string,Promise<void>>();
const valid=(value:unknown)=>{const n=Number(value??0);return Number.isInteger(n)?Math.max(0,Math.min(2,n)):0;};
function saveUnlock(key:string,level:number){
 const prior=pending.get(key)??Promise.resolve();
 const next=prior.catch(()=>undefined).then(async()=>{const old=valid(await AsyncStorage.getItem(key));if(level>old)await AsyncStorage.setItem(key,String(level));});
 pending.set(key,next);void next.finally(()=>{if(pending.get(key)===next)pending.delete(key);}).catch(()=>undefined);
 return next;
}
/** Local game difficulty only. Never awards BP, QMP or authoritative progress. */
export function useKingdomLocalDifficulty(gameId:string){
 const {user}=useAuth();const key=user?.id?'@buklod/kingdom/difficulty-v1/'+user.id+'/'+gameId:'';
 const keyRef=useRef(key);keyRef.current=key;
 const [state,setState]=useState({key:'',tier:0,unlocked:0,ready:false});
 const stateRef=useRef(state);stateRef.current=state;
 const [notice,setNotice]=useState('');
 const update=useCallback((next:typeof state)=>{stateRef.current=next;setState(next);},[]);
 useEffect(()=>{
  let live=true;setNotice('');update({key,tier:0,unlocked:0,ready:!key});
  if(key)void (pending.get(key)??Promise.resolve()).catch(()=>undefined).then(()=>AsyncStorage.getItem(key)).then(value=>{
   if(live&&keyRef.current===key){const unlocked=valid(value);update({key,tier:unlocked,unlocked,ready:true});}
  }).catch(()=>{if(live&&keyRef.current===key){update({key,tier:0,unlocked:0,ready:true});setNotice('Saved difficulty unavailable; free practice is available.');}});
  return()=>{live=false;};
 },[key,update]);
 const select=useCallback((tier:number)=>{const old=stateRef.current;if(old.key===keyRef.current&&old.ready&&Number.isInteger(tier)&&tier>=0&&tier<=old.unlocked)update({...old,tier});},[update]);
 const complete=useCallback((won:boolean)=>{
  const old=stateRef.current;if(!won||!old.ready||old.key!==keyRef.current)return;
  const unlocked=Math.max(old.unlocked,Math.min(2,old.tier+1));
  if(unlocked===old.unlocked)return;
  update({...old,unlocked});
  if(old.key)void saveUnlock(old.key,unlocked).catch(()=>{if(keyRef.current===old.key)setNotice('Level unlocked for this session; local save failed.');});
 },[update]);
 const restart=useCallback(()=>{const old=stateRef.current;if(old.key===keyRef.current&&old.ready)update({...old,tier:old.unlocked});},[update]);
 return {tier:state.key===key?state.tier:0,unlocked:state.key===key?state.unlocked:0,ready:state.key===key&&state.ready,notice,select,complete,restart};
}
export function KingdomDifficultyPicker({difficulty,selectable=true,objective}:{difficulty:ReturnType<typeof useKingdomLocalDifficulty>;selectable?:boolean;objective:string}){
 return <View style={s.root}><Text style={s.title}>CHALLENGE • {KINGDOM_SIMULATION_TIERS[difficulty.tier].toUpperCase()}</Text>
  <Text style={s.objective}>{objective}</Text>
  {selectable?<View style={s.row}>{KINGDOM_SIMULATION_TIERS.map((name,i)=><Pressable key={name} accessibilityRole="button" accessibilityState={{selected:difficulty.tier===i,disabled:!difficulty.ready||i>difficulty.unlocked}} disabled={!difficulty.ready||i>difficulty.unlocked}
   onPress={()=>difficulty.select(i)} style={[s.choice,difficulty.tier===i&&s.selected,i>difficulty.unlocked&&s.locked]}><Text style={s.label}>{name}{i>difficulty.unlocked?' 🔒':''}</Text></Pressable>)}</View>:null}
  {!!difficulty.notice&&<Text style={s.objective}>{difficulty.notice}</Text>}
 </View>;
}
const s=StyleSheet.create({root:{gap:7,padding:11,borderRadius:12,backgroundColor:'#243a43',borderColor:'#849e96',borderWidth:1},title:{color:'#ffe8ae',fontWeight:'900',fontSize:12},objective:{color:'#e4eadf',fontSize:12,lineHeight:18},row:{flexDirection:'row',gap:6,flexWrap:'wrap'},choice:{flex:1,minWidth:85,padding:10,borderWidth:1,borderColor:'#889e99',borderRadius:8,alignItems:'center'},selected:{backgroundColor:'#46766a',borderColor:'#e7d099'},locked:{opacity:.45},label:{color:'#fff1d0',fontSize:11,fontWeight:'800'}});

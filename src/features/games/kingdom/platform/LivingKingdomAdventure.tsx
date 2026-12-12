import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,AppState,Platform,Pressable,StyleSheet,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {router,useFocusEffect} from 'expo-router';
import {useAuth} from '@/providers/AuthProvider';
import {playBuklodGameFeedback} from '@/features/games/runtime/BuklodGameFeedback';
import catalog from './game-catalog.json';
import {getKingdomCinematicScene} from './KingdomCinematicScenes';
import {createLivingKingdomStore,createMission,harvest,worldPosition,KINGDOM_TIERS,MISSION_COUNT,RESOURCES,type Mission} from './livingKingdomMissions.mjs';
const store=createLivingKingdomStore(AsyncStorage);
const STRUCTURES=['⛺','🏡','🏘️','🏙️','🏰'];
const ICONS={wood:'🪵',stone:'🪨',food:'🌾'};
export type LivingKingdomTab='world'|'missions'|'games'|'progress';
const TABS=[{id:'world',label:'World',icon:'🏰'},{id:'missions',label:'Missions',icon:'⚒️'},{id:'games',label:'Games',icon:'🎮'},{id:'progress',label:'Progress',icon:'🏆'}] as const;
export function LivingKingdomTabs({tab,onChange}:{tab:LivingKingdomTab;onChange:(tab:LivingKingdomTab)=>void}){
 return <View style={s.tabs}>{TABS.map(item=><Pressable key={item.id} accessibilityRole="tab" accessibilityState={{selected:tab===item.id}} onPress={()=>onChange(item.id)} style={[s.tab,tab===item.id&&s.selected]}><Text style={s.symbol}>{item.icon}</Text><Text style={s.label}>{item.label}</Text></Pressable>)}</View>;
}
export function LivingKingdomAdventure({tab,motion}:{tab:LivingKingdomTab;motion:boolean}){
 const {user}=useAuth();
 return <AccountAdventure key={user?.id??'guest'} owner={user?.id??null} tab={tab} motion={motion}/>;
}
function AccountAdventure({owner,tab,motion}:{owner:string|null;tab:LivingKingdomTab;motion:boolean}){
 const [completed,setCompleted]=useState<number|null>(null),[run,setRun]=useState<Mission|null>(null);
 const runRef=useRef<Mission|null>(null),busy=useRef(false),live=useRef(true);
 const [saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const [station,setStation]=useState(catalog.characters[0].stationId);
 const [focused,setFocused]=useState(false),[foreground,setForeground]=useState(AppState.currentState==='active'),[reduced,setReduced]=useState(true);
 const [lastTile,setLastTile]=useState<number|null>(null);
 const burst=useRef(new Animated.Value(1)).current,unlock=useRef(new Animated.Value(1)).current;
 const animationAllowed=motion&&focused&&foreground&&!reduced;
 const install=(v:Mission|null)=>{runRef.current=v;setRun(v);};
 useEffect(()=>{live.current=true;return ()=>{live.current=false;};},[]);
 useEffect(()=>{let alive=true;if(owner){setNotice('');void store.read(owner).then(n=>{if(alive)setCompleted(n);}).catch(()=>{if(alive)setNotice('Saved world unavailable. Retry loading before playing.');});}return ()=>{alive=false;};},[owner,retry]);
 useFocusEffect(useCallback(()=>{setFocused(true);return ()=>setFocused(false);},[]));
 useEffect(()=>{let active=true;void AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(active)setReduced(v);}).catch(()=>undefined);
 const a=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced),b=AppState.addEventListener('change',v=>setForeground(v==='active'));return ()=>{active=false;a.remove();b.remove();};},[]);
 useEffect(()=>{if(!animationAllowed){burst.stopAnimation();unlock.stopAnimation();burst.setValue(1);unlock.setValue(1);}return ()=>{burst.stopAnimation();unlock.stopAnimation();};},[animationAllowed,burst,unlock]);
 function animate(value:Animated.Value){if(!animationAllowed)return;value.stopAnimation();value.setValue(.82);Animated.spring(value,{toValue:1,speed:18,bounciness:10,useNativeDriver:Platform.OS!=='web',isInteraction:false}).start();}
 function selectTile(id:number){const current=runRef.current;if(!current||busy.current)return;const next=harvest(current,id);if(next===current)return;install(next);setLastTile(id);animate(burst);if(focused&&foreground)void playBuklodGameFeedback(next.status==='won'?'success':next.status==='lost'?'failure':'collect');}
 async function save(){const current=runRef.current;if(!owner||!current||current.status!=='won'||busy.current)return;busy.current=true;setSaving(true);setNotice('');
 try{const n=await store.complete(owner,current);if(!live.current)return;setCompleted(n);install(null);setNotice(n===MISSION_COUNT?'Kingdom complete!':n%3===0?'New Kingdom tier unlocked!':'Mission cleared. Progress saved.');animate(unlock);}
 catch{if(live.current)setNotice('Save failed. Your completed mission is still here; tap Save again.');}finally{busy.current=false;if(live.current)setSaving(false);}}
 const p=worldPosition(completed??0),selected=catalog.characters.find(c=>c.stationId===station)??catalog.characters[0];
 if(tab==='games')return <View style={s.panel}><Text style={s.heading}>Game Library</Text><Text style={s.help}>13 stations · 39 games. Choose a station, then tap a game.</Text><View style={s.grid}>{catalog.characters.map(c=><Pressable key={c.stationId} accessibilityRole="button" accessibilityState={{selected:station===c.stationId}} onPress={()=>setStation(c.stationId)} style={[s.station,station===c.stationId&&s.selected]}><Text style={s.label}>{getKingdomCinematicScene(c.stationId)?.glyph??'🎮'} {c.characterId.toUpperCase()}</Text></Pressable>)}</View>
 {selected.games.map(game=><Pressable key={game.id} accessibilityRole="button" accessibilityLabel={'Play '+game.title} onPress={()=>router.push({pathname:('/games/'+selected.stationId) as any,params:{gameId:game.id}})} style={({pressed})=>[s.gameCard,pressed&&{opacity:.75}]}><Text style={s.gameGlyph}>{getKingdomCinematicScene(game.id)?.glyph??'🎮'}</Text><View style={{flex:1}}><Text style={s.cardTitle}>{game.title}</Text><Text style={s.help}>{game.genre.toUpperCase()} · {game.status==='existing'?'Original':'Local adventure'}</Text></View><Text style={s.play}>PLAY</Text></Pressable>)}
 <Pressable accessibilityRole="button" onPress={()=>router.navigate('/games' as any)} style={s.secondary}><Text style={s.label}>OPEN FULL CHARACTER MAP</Text></Pressable></View>;
 return <View style={s.panel}><Animated.View style={[s.banner,{transform:[{scale:unlock}]}]}><Text style={s.gameGlyph}>{STRUCTURES[p.tier]}</Text><View style={{flex:1}}><Text style={s.heading}>{completed===null?'Living Kingdom':KINGDOM_TIERS[p.tier]}</Text><Text style={s.help}>{completed===null?'Account-local world adventure':completed+' / '+MISSION_COUNT+' missions cleared'}</Text></View></Animated.View>
 {completed!==null&&<View style={s.track}><View style={[s.fill,{width:(completed/MISSION_COUNT*100)+'%' as `${number}%`}]}/></View>}
 {tab!=='missions'&&<View style={s.grid}>{KINGDOM_TIERS.map((tier,i)=><View key={tier} style={[s.tier,i===p.tier&&s.selected]}><Text style={s.symbol}>{STRUCTURES[i]}</Text><Text style={s.label}>{tier}</Text><Text style={s.help}>{completed===null?'—':completed>=3*(i+1)?'Completed':i<=p.tier?'Unlocked':'Locked'}</Text></View>)}</View>}
 {!owner?<Text style={s.help}>Sign in to save and resume your world.</Text>:completed===null?<><Text style={s.help}>{notice||'Loading saved world…'}</Text>{!!notice&&<Pressable accessibilityRole="button" onPress={()=>setRetry(n=>n+1)} style={s.secondary}><Text style={s.label}>RETRY LOAD</Text></Pressable>}</>:p.finished?<Text style={s.cardTitle}>Kingdom complete! All 15 missions saved.</Text>:tab==='missions'?<>
 <Text style={s.cardTitle}>Mission {p.mission} · {KINGDOM_TIERS[p.tier]}</Text>
 {!run?<><Text style={s.help}>Collect wood, stone and food before moves run out. Double-yield tiles save moves; blocked tiles waste a move. Later missions need more resources with fewer spare moves.</Text><Pressable accessibilityRole="button" style={s.primary} onPress={()=>{setNotice('');install(createMission(completed));}}><Text style={s.primaryText}>START MISSION</Text></Pressable></>:<>
 <Text style={s.cardTitle}>{RESOURCES.map((r,i)=>ICONS[r]+' '+run.stock[i]+'/'+run.targets[i]).join('   ')} · {run.moves} moves</Text>
 <View style={s.board}>{run.cells.map(tile=><Animated.View key={tile.id} style={{width:(100/run.size)+'%' as `${number}%`,padding:3,transform:[{scale:lastTile===tile.id?burst:1}]}}><Pressable accessibilityRole="button" accessibilityLabel={tile.used?'Collected':tile.resource+' '+tile.yield} disabled={tile.used||run.status!=='playing'} onPress={()=>selectTile(tile.id)} style={[s.cell,tile.used&&s.used]}><Text style={s.symbol}>{tile.used?'✓':tile.yield===0?'⛔':ICONS[tile.resource]}</Text><Text style={s.label}>{tile.used?'':tile.yield===0?'Blocked':'+'+tile.yield}</Text></Pressable></Animated.View>)}</View>
 {run.status==='won'?<Pressable accessibilityRole="button" disabled={saving} onPress={()=>void save()} style={s.primary}><Text style={s.primaryText}>{saving?'SAVING…':'MISSION CLEAR · SAVE & UNLOCK'}</Text></Pressable>:run.status==='lost'?<Pressable accessibilityRole="button" onPress={()=>install(createMission(completed))} style={s.secondary}><Text style={s.label}>RETRY MISSION</Text></Pressable>:null}</>}</>:<Text style={s.help}>Open Missions to build your world. Every three completed missions unlock the next tier.</Text>}
 {!!notice&&completed!==null?<Text accessibilityLiveRegion="polite" style={s.cardTitle}>{notice}</Text>:null}<Text style={s.help}>Local entertainment only. No BP, XP, rank, cash or server construction rewards.</Text></View>;
}
const s=StyleSheet.create({tabs:{flexDirection:'row',gap:5},tab:{flex:1,minHeight:58,alignItems:'center',justifyContent:'center',backgroundColor:'#172b40',borderRadius:11,borderWidth:1,borderColor:'#516478'},selected:{borderColor:'#f1d08a',backgroundColor:'#285352'},symbol:{fontSize:20},label:{fontSize:11,fontWeight:'800',color:'#f7e9cf',textAlign:'center'},panel:{gap:12,backgroundColor:'#12273a',borderRadius:16,borderWidth:1,borderColor:'#536c75',padding:12},heading:{fontSize:23,fontWeight:'900',color:'#fff0c8'},help:{fontSize:12,lineHeight:18,color:'#cbdde3'},cardTitle:{fontSize:15,fontWeight:'800',color:'#fff1ce'},banner:{flexDirection:'row',alignItems:'center',gap:13},track:{height:9,backgroundColor:'#344653',borderRadius:5,overflow:'hidden'},fill:{height:'100%',backgroundColor:'#9edfb1'},grid:{flexDirection:'row',flexWrap:'wrap',gap:7},tier:{minWidth:90,flexGrow:1,padding:9,alignItems:'center',borderWidth:1,borderColor:'#526675',borderRadius:10},station:{minHeight:44,minWidth:83,flexGrow:1,justifyContent:'center',borderRadius:10,borderWidth:1,borderColor:'#536b7c',padding:8},gameCard:{flexDirection:'row',alignItems:'center',gap:12,minHeight:74,padding:12,backgroundColor:'#203e4c',borderRadius:13,borderWidth:1,borderColor:'#78908a'},gameGlyph:{fontSize:30},play:{fontSize:12,fontWeight:'900',color:'#f4d28d'},board:{flexDirection:'row',flexWrap:'wrap'},cell:{minHeight:52,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#9cb68d',borderRadius:8,backgroundColor:'#315749'},used:{backgroundColor:'#26333b',opacity:.55},primary:{minHeight:48,justifyContent:'center',alignItems:'center',borderRadius:10,backgroundColor:'#efd08d',padding:10},primaryText:{color:'#203541',fontSize:13,fontWeight:'900'},secondary:{minHeight:46,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#a8b89d',borderRadius:10,padding:9}});

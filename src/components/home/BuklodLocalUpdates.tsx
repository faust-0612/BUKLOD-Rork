import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Pressable,Text,TextInput,View} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import {supabase} from '@/lib/supabase';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';

type Locality={municipality:string;province:string};
type Item={lastVerifiedAt?:string;localities?:Locality[];id:string;sourceId:string;source:string;category:string;title:string;body:string|null;photo?:string|null;mode:'full'|'headline';origin?:string;url:string;publishedAt:string};
type Source={id:string;name:string;category:string;url:string};
type Portal={id:string;source:string;title:string;url:string};
type SourceHealth={id:string;state:'available'|'partial'|'empty'|'unavailable';count:number};
type Feed={ok:boolean;generatedAt:string;items:Item[];cachedLocalItems?:Item[];sources:Source[];portals?:Portal[];sourceHealth?:SourceHealth[];localCoverage?:{state:'checked'|'partial'|'unavailable'};partial?:boolean;stale?:boolean};
const KEY='buklod:local-government-updates:v1', TTL=15*60_000, MAX_OFFLINE=24*60*60_000;
let current:Feed|null=null;
let pending:Promise<Feed>|null=null;
function valid(value:any):value is Feed {
 return value?.ok===true&&Number.isFinite(Date.parse(value.generatedAt))&&Array.isArray(value.items)&&Array.isArray(value.sources);
}
async function load(force=false):Promise<Feed>{
 if(!force&&current&&Date.now()-Date.parse(current.generatedAt)<TTL&&!current.stale)return current;
 if(!pending)pending=(async()=>{
 const {data,error}=await supabase.functions.invoke('buklod-government-updates',{body:{}});
 if(error||!valid(data))throw Error('Updates unavailable');
 current=data;
 // Full upstream text and image URLs are not retained on disk. Withdrawn content can disappear on refresh.
 await AsyncStorage.setItem(KEY,JSON.stringify({...data,cachedLocalItems:Array.isArray(data.cachedLocalItems)?data.cachedLocalItems.map((item:Item)=>({...item,body:null,photo:null})):undefined,items:data.items.filter((item:Item)=>item.mode==='headline').map((item:Item)=>({...item,body:null,photo:null}))})).catch(()=>{});
 return data;
 })().finally(()=>{pending=null;});
 return pending;
}
async function openSource(value:string){try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password)await WebBrowser.openBrowserAsync(url.href);}catch{/* no unsafe navigation */}}
const locationKey=(value:string)=>value.trim().normalize('NFC').toLowerCase().replace(/\s+/g,' ');
const CATEGORIES=['All','Local','Safety','Science','Education','Health','Services'];

const FALLBACK_PORTALS:Portal[]=[
 {id:'pia-regional',source:'Philippine Information Agency',title:'Regional news across the Philippines',url:'https://pia.gov.ph/category/regions/'},
 {id:'pagasa-cyclone',source:'DOST-PAGASA',title:'Tropical cyclone bulletin',url:'https://www.pagasa.dost.gov.ph/tropical-cyclone/severe-weather-bulletin'},
 {id:'phivolcs-earthquake',source:'DOST-PHIVOLCS',title:'Latest earthquake information',url:'https://earthquake.phivolcs.dost.gov.ph/'},
 {id:'dost4a-news',source:'DOST CALABARZON',title:'Regional science and technology news',url:'https://region4a.dost.gov.ph/category/news/'}
];
// Static directory from the same fixed official registry as the backend. Links are not news articles.
const FALLBACK_SOURCES:Source[]=[
 {
  "id": "tanay",
  "name": "Municipality of Tanay",
  "category": "Local",
  "url": "https://tanay.gov.ph"
 },
 {
  "id": "rizal",
  "name": "Rizal Provincial Government",
  "category": "Local",
  "url": "https://rizalprovince.ph"
 },
 {
  "id": "dost4a",
  "name": "DOST CALABARZON",
  "category": "Science",
  "url": "https://region4a.dost.gov.ph"
 },
 {
  "id": "dost",
  "name": "DOST",
  "category": "Science",
  "url": "https://dost.gov.ph"
 },
 {
  "id": "pagasa",
  "name": "DOST-PAGASA",
  "category": "Safety",
  "url": "https://pagasa.dost.gov.ph"
 },
 {
  "id": "phivolcs",
  "name": "DOST-PHIVOLCS",
  "category": "Safety",
  "url": "https://phivolcs.dost.gov.ph"
 },
 {
  "id": "ocd",
  "name": "Office of Civil Defense",
  "category": "Safety",
  "url": "https://ocd.gov.ph"
 },
 {
  "id": "ndrrmc",
  "name": "NDRRMC",
  "category": "Safety",
  "url": "https://ndrrmc.gov.ph"
 },
 {
  "id": "deped",
  "name": "DepEd",
  "category": "Education",
  "url": "https://deped.gov.ph"
 },
 {
  "id": "doh",
  "name": "DOH",
  "category": "Health",
  "url": "https://doh.gov.ph"
 },
 {
  "id": "dswd",
  "name": "DSWD",
  "category": "Services",
  "url": "https://dswd.gov.ph"
 },
 {
  "id": "dilg",
  "name": "DILG",
  "category": "Services",
  "url": "https://dilg.gov.ph"
 },
 {
  "id": "dti",
  "name": "DTI",
  "category": "Services",
  "url": "https://dti.gov.ph"
 },
 {
  "id": "da",
  "name": "Department of Agriculture",
  "category": "Services",
  "url": "https://da.gov.ph"
 },
 {
  "id": "doe",
  "name": "Department of Energy",
  "category": "Services",
  "url": "https://doe.gov.ph"
 },
 {
  "id": "dpwh",
  "name": "DPWH",
  "category": "Services",
  "url": "https://dpwh.gov.ph"
 },
 {
  "id": "pia",
  "name": "Philippine Information Agency",
  "category": "Local",
  "url": "https://pia.gov.ph"
 },
 {
  "id": "dole",
  "name": "DOLE",
  "category": "Services",
  "url": "https://dole.gov.ph"
 },
 {
  "id": "dict",
  "name": "DICT",
  "category": "Science",
  "url": "https://dict.gov.ph"
 }
];
const HEALTH_LABEL={available:'Updates received',partial:'Some feeds unavailable',empty:'No matching indexed items',unavailable:'Unable to check'};
export default function BuklodLocalUpdates({active=true}:{active?:boolean}){
 const {theme}=useBuklodTheme();
 const [open,setOpen]=useState(false),[feed,setFeed]=useState<Feed|null>(current),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [category,setCategory]=useState('All'),[search,setSearch]=useState(''),[expanded,setExpanded]=useState<string|null>(null),[limit,setLimit]=useState(8),[directory,setDirectory]=useState(false);
 const [municipality,setMunicipality]=useState(''),[province,setProvince]=useState('');
 const alive=useRef(true),serial=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const refresh=async(force=false)=>{
 const id=++serial.current;setBusy(true);setError(false);
 try{
 if(!current){const raw=await AsyncStorage.getItem(KEY).catch(()=>null);if(raw){try{const saved=JSON.parse(raw);if(valid(saved)&&Date.now()-Date.parse(saved.generatedAt)<MAX_OFFLINE){current={...saved,stale:true};if(alive.current&&id===serial.current)setFeed(current);}}catch{}}}
 const result=await load(force);if(alive.current&&id===serial.current)setFeed(result);
 }catch{if(alive.current&&id===serial.current){setError(true);current=current&&Date.now()-Date.parse(current.generatedAt)<MAX_OFFLINE?{...current,items:current.items.filter(item=>item.mode==='headline').map(item=>({...item,body:null,photo:null})),stale:true}:null;setFeed(current);}}
 finally{if(alive.current&&id===serial.current)setBusy(false);}
 };
 useEffect(()=>{if(!open||!active)return;void refresh();const timer=setInterval(()=>void refresh(),TTL);return()=>clearInterval(timer);},[open,active]);
 const townKey=locationKey(municipality),provinceKey=locationKey(province);
 const locationFiltered=!!(townKey||provinceKey);
 const matchesLocation=(item:Item)=>!locationFiltered||(Array.isArray(item.localities)&&item.localities.some(place=>
   (!townKey||typeof place?.municipality==='string'&&locationKey(place.municipality)===townKey)&&
   (!provinceKey||typeof place?.province==='string'&&locationKey(place.province)===provinceKey)));
 const now=Date.now();
 const fallback=(Array.isArray(feed?.cachedLocalItems)?feed.cachedLocalItems:[]).filter(item=>{
  const age=now-Date.parse(item?.lastVerifiedAt??'');
  return item?.mode==='headline'&&age>=0&&age<MAX_OFFLINE;
 }).map(item=>({...item,body:null,photo:null}));
 const filtered=[...(feed?.items??[]),...fallback].filter(x=>matchesLocation(x)&&(category==='All'||category===x.category||(category==='Local'&&!!x.localities?.length))&&(!search.trim()||(x.title+' '+x.source+' '+(x.body??'')).toLowerCase().includes(search.trim().toLowerCase())));
 const regionalPortal=FALLBACK_PORTALS.find(p=>p.id==='pia-regional')!;
 const localFresh=!!feed&&!error&&!feed.stale&&Date.now()-Date.parse(feed.generatedAt)<=TTL;
 const localEmptyMessage=!localFresh||!feed?.localCoverage||feed.localCoverage.state==='unavailable'
   ?'Hindi makumpirma ngayon ang lokal na updates. Tingnan ang opisyal na regional news.'
   :feed.localCoverage.state==='partial'
     ?'Walang tugma sa mga nasuring lokal na feed. May mga source na hindi pa ma-check.'
     :'Walang tugma sa mga nasuring opisyal na feed. Hindi ibig sabihin na walang bagong advisory.';
 const sourceDirectory=(feed?.sources?.length?feed.sources:FALLBACK_SOURCES).filter(s=>(category==='All'||category===s.category)&&(!search.trim()||(s.name+' '+s.url).toLowerCase().includes(search.trim().toLowerCase())));
 const muted={color:theme.textMuted,fontSize:12};
 const body={color:theme.textPrimary,fontSize:15,lineHeight:23};
 const button={padding:10,borderRadius:12,borderWidth:1,borderColor:theme.border};
 return <View style={{backgroundColor:theme.surface,borderColor:theme.border,borderWidth:1,borderRadius:16,padding:12,gap:10}}>
 <Pressable accessibilityRole="button" accessibilityState={{expanded:open}} onPress={()=>setOpen(!open)} style={{flexDirection:'row',alignItems:'center',gap:10}}>
 <MaterialCommunityIcons name="newspaper-variant-outline" size={28} color={theme.accent}/>
 <View style={{flex:1}}><Text style={{color:theme.textPrimary,fontWeight:'800',fontSize:18}}>Local News & Government Updates</Text><Text style={muted}>{[municipality.trim(),province.trim()].filter(Boolean).join(' · ')||'Philippines'}</Text></View>
 <MaterialCommunityIcons name={open?'chevron-up':'chevron-down'} size={24} color={theme.accent}/>
 </Pressable>
 {open&&<>
 <Text style={muted}>Government websites and RSS work without Facebook. Full content appears only when authorized. For emergencies, consult the official bulletin; this is not an emergency warning service.</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{CATEGORIES.map(c=><Pressable key={c} accessibilityRole="button" accessibilityState={{selected:c===category}} style={[button,c===category&&{backgroundColor:theme.accentSoft}]} onPress={()=>{setCategory(c);setLimit(8);}}><Text style={{color:theme.textPrimary}}>{c}</Text></Pressable>)}</View>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
 <TextInput accessibilityLabel="Filter by city or municipality" placeholder="City or municipality" maxLength={70} placeholderTextColor={theme.textMuted} value={municipality} onChangeText={s=>{setMunicipality(s);setLimit(8);}} style={[button,{color:theme.textPrimary,flexGrow:1}]}/>
 <TextInput accessibilityLabel="Filter by province or NCR area" placeholder="Province or NCR" maxLength={70} placeholderTextColor={theme.textMuted} value={province} onChangeText={s=>{setProvince(s);setLimit(8);}} style={[button,{color:theme.textPrimary,flexGrow:1}]}/>
 {locationFiltered&&<Pressable accessibilityRole="button" style={button} onPress={()=>{setMunicipality('');setProvince('');setLimit(8);}}><Text style={{color:theme.accent}}>Clear location</Text></Pressable>}
 </View>
 {locationFiltered&&<Text style={muted}>Showing articles with a matching place from the available official feeds. Not all areas have current items.</Text>}
 {locationFiltered&&(category!=='All'||!(feed?.portals??FALLBACK_PORTALS).some(p=>p.id==='pia-regional'))&&<Pressable accessibilityRole="link" onPress={()=>void openSource(regionalPortal.url)} style={button}><Text style={{color:theme.accent}}>{regionalPortal.title} · PIA</Text></Pressable>}
 <TextInput accessibilityLabel="Search government updates" placeholder="Search barangay, town, agency or topic" placeholderTextColor={theme.textMuted} value={search} onChangeText={s=>{setSearch(s);setLimit(8);}} style={[button,{color:theme.textPrimary}]}/>
 <View style={{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'}}><Pressable disabled={busy} accessibilityRole="button" onPress={()=>void refresh(true)} style={button}><Text style={{color:theme.accent}}>Refresh</Text></Pressable><Pressable accessibilityRole="button" onPress={()=>setDirectory(!directory)} style={button}><Text style={{color:theme.accent}}>Sources</Text></Pressable>{busy&&<ActivityIndicator color={theme.accent}/>}</View>
 {feed&&<Text style={muted}>Last synchronized: {new Date(feed.generatedAt).toLocaleString()}{error||feed.stale||Date.now()-Date.parse(feed.generatedAt)>TTL?' · Cached / may be outdated':''}{feed.partial?' · Some sources unavailable':''}</Text>}
 {error&&<Text style={{color:theme.danger}}>Hindi makuha ang bagong updates. Subukang muli. {feed?'Showing available cached headlines.':'Official bulletin links remain available.'}</Text>}
 {(category==='All'||category==='Safety'||category==='Science')&&(feed?.portals??FALLBACK_PORTALS).filter(p=>category==='All'||(category==='Science'?p.id==='dost4a-news':p.id!=='dost4a-news'&&p.id!=='pia-regional')).map(p=><Pressable key={p.id} accessibilityRole="link" onPress={()=>void openSource(p.url)} style={button}><Text style={{...body,fontWeight:'700'}}>{p.title}</Text><Text style={muted}>{p.source} · Open official bulletin (no Facebook)</Text></Pressable>)}
 {(directory||(!busy&&error&&!feed))&&<Text style={muted}>Official source directory · links only, not current advisories</Text>}
 {(directory||(!busy&&error&&!feed))&&sourceDirectory.map(s=><Pressable key={s.id} accessibilityRole="link" onPress={()=>void openSource(s.url)} style={button}><Text style={body}>{s.name}</Text><Text style={muted}>{s.category} · {!feed||feed.stale||error?'Not currently verified':HEALTH_LABEL[feed.sourceHealth?.find(x=>x.id===s.id)?.state??'unavailable']}</Text></Pressable>)}
 {!busy&&!filtered.length&&<Text style={muted}>{locationFiltered?localEmptyMessage:'Walang nakuhang updates para sa filter na ito. Hindi ibig sabihin na walang bagong advisory.'}</Text>}
 {filtered.slice(0,limit).map(x=><View key={x.id} style={[button,{gap:7}]}>
 <Text style={muted}>{x.source} · {x.category} · {new Date(x.publishedAt).toLocaleString()}</Text>
 {x.lastVerifiedAt&&<Text style={muted}>Previously verified headline · source update unavailable · {new Date(x.lastVerifiedAt).toLocaleString()}</Text>}
 {x.localities?.length ? <Text style={muted}>{x.localities.map(place=>[place.municipality,place.province].filter(Boolean).join(', ')).join(' · ')}</Text> : null}
 <Text style={{...body,fontWeight:'800'}}>{x.title}</Text>
 <Text style={muted}>{x.mode==='full'?(x.body?'Original post text':'Image announcement — no accompanying text'):x.origin==='direct-rss'?'Official RSS headline — full text not available here':'Indexed headline only — full text not available'}</Text>
 {x.mode==='full'&&x.body&&<><Text selectable style={body} numberOfLines={expanded===x.id?undefined:4}>{x.body}</Text><Pressable accessibilityRole="button" accessibilityState={{expanded:expanded===x.id}} onPress={()=>setExpanded(expanded===x.id?null:x.id)}><Text style={{color:theme.accent,fontWeight:'700'}}>{expanded===x.id?'Show less':'Read full post here'}</Text></Pressable></>}
 {x.photo&&<>{expanded===x.id?<Image accessibilityLabel="Source announcement image" source={{uri:x.photo}} resizeMode="contain" style={{width:'100%',height:300,borderRadius:8}}/>:<Pressable accessibilityRole="button" onPress={()=>setExpanded(x.id)}><Text style={{color:theme.accent}}>Show source image</Text></Pressable>}</>}
 <Pressable accessibilityRole="link" onPress={()=>void openSource(x.url)}><Text style={{color:theme.accent}}>{x.mode==='full'?'Original source (optional)':'Read at publisher'}</Text></Pressable>
 </View>)}
 {filtered.length>limit&&<Pressable accessibilityRole="button" onPress={()=>setLimit(n=>n+8)} style={button}><Text style={{color:theme.accent}}>More updates</Text></Pressable>}
 </>}
 </View>;
}


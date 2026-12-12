import React,{useState} from 'react';
import {Image,Linking,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Redirect,router} from 'expo-router';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {isGenesisPreviewBuild,GENESIS_PALETTE} from '@/features/season2/genesis/genesisContract';
import {getGenesisDeviceQuality} from '@/features/season2/genesis/genesisDeviceQuality';
import GenesisKingdomSoundtrack from '@/features/season2/genesis/GenesisKingdomSoundtrack';
import GenesisLivingWorldLayer from '@/features/season2/genesis/GenesisLivingWorldLayer';
import {getVillageHeroCount} from '@/features/season2/genesis/genesisLivingWorldScenes';
import {APPROVED_WORLD_ATLASES} from '@/features/season2/genesis/genesisLivingWorldAtlas.generated';
import BuklodKingdomAdSlot from '@/components/BuklodKingdomAdSlot';
import {noteBuklodVideoScroll} from '@/lib/buklodVideoScrollSignal';
import {LivingKingdomAdventure,LivingKingdomTabs,type LivingKingdomTab} from '@/features/games/kingdom/platform/LivingKingdomAdventure';
import {useIsFocused} from '@react-navigation/native';

const ART={
 kingdom:{large:require('../../assets/season2/genesis/kingdom/kingdom-nature-panorama.webp'),compact:require('../../assets/season2/genesis/kingdom/kingdom-nature-panorama-compact.webp')},
 village:{large:require('../../assets/season2/genesis/world/buklod-community-village-stage1.webp'),compact:require('../../assets/season2/genesis/world/buklod-community-village-stage1.webp')},
};
const REALMS=[{id:'kingdom',label:'Kingdom panorama',caption:'Discover the mountains, river and citadel.'},{id:'village',label:'Living village',caption:'Explore the farms, gathering places and community market.'}] as const;
type Realm=typeof REALMS[number]['id'];
function KingdomExperience(){
 const [realm,setRealm]=useState<Realm>('village');
 const [tab,setTab]=useState<LivingKingdomTab>('world');
 const focused=useIsFocused();
 const [motion,setMotion]=useState(true);
 const [variant,setVariant]=useState(0);
 const heroes=getVillageHeroCount();
 const {width}=useWindowDimensions();
 const quality=getGenesisDeviceQuality('kingdom');
 const artwork=ART[realm];
 const credits=[...new Map(APPROVED_WORLD_ATLASES.filter(a=>a.license==='CC-BY-4.0').map(a=>[a.author+'|'+a.sourceUrl,a])).values()];
 return <ScrollView style={styles.screen} contentContainerStyle={styles.content}
    scrollEventThrottle={16} onScroll={()=>noteBuklodVideoScroll()}>
   <View style={styles.header}>
    <Pressable accessibilityRole="button" accessibilityLabel="Return to Home" style={styles.back}
      onPress={()=>router.canGoBack()?router.back():router.replace('/(tabs)/hub')}>
     <MaterialCommunityIcons name="arrow-left" color={GENESIS_PALETTE.gold} size={23}/>
    </Pressable>
    <View style={{flex:1}}>
     <Text style={styles.kicker}>BUKLOD · GENESIS</Text>
     <Text style={styles.title}>Kingdom</Text>
     <Text style={styles.sub}>Living World</Text>
    </View>
   </View>
   <LivingKingdomTabs tab={tab} onChange={setTab}/>
   <LivingKingdomAdventure tab={tab} motion={motion&&focused}/>
   {tab==='world'?<>
   <Pressable accessibilityRole="button" accessibilityLabel="Play Kingdom games" onPress={()=>router.navigate('/games' as any)} style={[styles.toggle,styles.selected]}>
    <MaterialCommunityIcons name="gamepad-variant-outline" size={25} color={GENESIS_PALETTE.gold}/>
    <View style={{flex:1,marginHorizontal:10}}><Text style={styles.choiceText}>Play Kingdom games</Text><Text style={styles.sub}>39 games · 13 character stations</Text></View>
    <MaterialCommunityIcons name="chevron-right" size={26} color={GENESIS_PALETTE.gold}/>
   </Pressable>
   <View style={[styles.frame,{aspectRatio:16/9}]}>
    <Image key={'art-'+realm} source={quality==='minimal'?artwork.compact:artwork.large}
      style={StyleSheet.absoluteFill} resizeMode="stretch" fadeDuration={0} accessibilityLabel={realm==='kingdom'?'Illustrated kingdom panorama':'Illustrated village with farms, bridges and community market'}/>
    <GenesisLivingWorldLayer key={realm} active={motion&&focused} surface="kingdom" scene={realm} variant={variant} scale={Math.min(1.8,Math.max(.7,(width-24)/390))}/>
    <LinearGradient pointerEvents="none" colors={['transparent','rgba(5,10,25,.52)']} style={styles.shade}/>
    <Text style={styles.sceneLabel}>{realm==='kingdom'?'Kingdom of Light':'Community Village'}</Text>
   </View>
   <View style={styles.rail}>
    {REALMS.map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityState={{selected:realm===item.id}}
      onPress={()=>setRealm(item.id)} style={[styles.choice,realm===item.id&&styles.selected]}>
     <MaterialCommunityIcons name={item.id==='kingdom'?'castle':'home-group'} size={22} color={GENESIS_PALETTE.gold}/>
     <Text style={styles.choiceText}>{item.label}</Text>
     <Text style={styles.sub}>{item.caption}</Text>
    </Pressable>)}
   </View>
   {realm==='village'&&heroes>1?<Pressable accessibilityRole="button" accessibilityLabel="Show next world character" onPress={()=>setVariant(n=>(n+1)%heroes)} style={styles.toggle}><Text style={styles.choiceText}>Next character · {variant+1}/{heroes}</Text><MaterialCommunityIcons name="chevron-right" size={26} color={GENESIS_PALETTE.gold}/></Pressable>:null}
   <Pressable accessibilityRole="switch" accessibilityState={{checked:motion}} accessibilityLabel="Decorative world motion"
     onPress={()=>setMotion(x=>!x)} style={styles.toggle}>
     <Text style={styles.choiceText}>Decorative motion</Text>
     <MaterialCommunityIcons name={motion?'toggle-switch':'toggle-switch-off-outline'} size={35} color={motion?GENESIS_PALETTE.teal:GENESIS_PALETTE.gold}/>
   </Pressable>
   <GenesisKingdomSoundtrack key={realm} realm={realm}/>
   <Text style={styles.sub}>Explore the animated world, complete local resource missions and select games from the library. Local world progress does not grant points or authorize server construction.</Text>
   {credits.map(credit=><View key={credit.author+'|'+credit.sourceUrl}>
    <Text style={styles.credit}>{credit.author} · Rendered and optimized from original model.</Text>
    <Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(credit.sourceUrl).catch(()=>{})}><Text style={styles.credit}>Original artwork: {credit.sourceUrl}</Text></Pressable>
    <Pressable accessibilityRole="link" onPress={()=>void Linking.openURL('https://creativecommons.org/licenses/by/4.0/').catch(()=>{})}><Text style={styles.credit}>CC BY 4.0 license</Text></Pressable>
   </View>)}
   </>:null}
   <BuklodKingdomAdSlot placementId="kingdom_map_footer" kind="banner"/>
 </ScrollView>;
}
export default function GenesisKingdomRoute(){
 if(!isGenesisPreviewBuild())return <Redirect href="/(tabs)/hub"/>;
 return <KingdomExperience/>;
}
const styles=StyleSheet.create({
 screen:{flex:1,backgroundColor:GENESIS_PALETTE.void},
 content:{width:'100%',maxWidth:1000,alignSelf:'center',padding:12,paddingBottom:24,gap:12},
 header:{flexDirection:'row',alignItems:'center',gap:12},
 back:{width:48,height:48,borderRadius:14,borderWidth:1,borderColor:GENESIS_PALETTE.line,alignItems:'center',justifyContent:'center'},
 kicker:{color:GENESIS_PALETTE.gold,fontWeight:'800',fontSize:11,letterSpacing:1.2},
 title:{color:GENESIS_PALETTE.textOnDark,fontSize:27,fontWeight:'900'},
 sub:{color:'#D6E4F5',fontSize:12,lineHeight:17},
 frame:{width:'100%',overflow:'hidden',borderRadius:18,borderWidth:1,borderColor:GENESIS_PALETTE.line,backgroundColor:GENESIS_PALETTE.cosmos},
 shade:{position:'absolute',bottom:0,left:0,right:0,height:48},
 sceneLabel:{position:'absolute',bottom:10,left:12,color:'#FFF3D4',fontWeight:'900',fontSize:14},
 rail:{flexDirection:'row',gap:10},
 choice:{flex:1,minHeight:100,borderRadius:14,borderWidth:1,borderColor:GENESIS_PALETTE.line,padding:12,gap:4,backgroundColor:'rgba(16,30,60,.84)'},
 selected:{borderColor:GENESIS_PALETTE.gold,backgroundColor:'#233A60'},
 choiceText:{color:GENESIS_PALETTE.textOnDark,fontWeight:'800',fontSize:14},
 toggle:{minHeight:48,flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:12,borderRadius:14,backgroundColor:GENESIS_PALETTE.surface},
 credit:{color:'#B9CCE2',fontSize:10},
});

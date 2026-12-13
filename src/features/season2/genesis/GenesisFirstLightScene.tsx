import React,{useId} from 'react';
import Svg,{Defs,RadialGradient,LinearGradient,Stop,Rect,Ellipse,Circle,Path,G} from 'react-native-svg';

/** Original vector artwork, rendered locally with the existing react-native-svg dependency.
 * No photographic night scene, network request, or full-screen whitening filter.
 * Separate compositions retain visible planets in both landscape hero and portrait canvas.
 */
export function GenesisFirstLightScene({hero=false}:{hero?:boolean}) {
 const prefix='firstLight'+useId().replace(/[^a-zA-Z0-9_-]/g,'');
 const id=(name:string)=>prefix+name;
 const paint=(name:string)=>'url(#'+id(name)+')';
 const h=hero?230:620;
 const sunY=hero?76:120,planetY=hero?135:245,ringY=hero?53:76;
 const stars=[[17,.09],[42,.28],[78,.14],[105,.44],[131,.06],[164,.28],[193,.12],[233,.36],[262,.09],[294,.21],[323,.07],[365,.32],[343,.53],[285,.55],[217,.62],[150,.71],[63,.66],[21,.85],[107,.92],[250,.88],[370,.79]];
 return <Svg width="100%" height="100%" viewBox={'0 0 390 '+h} preserveAspectRatio="xMidYMid slice">
  <Defs>
   <LinearGradient id={id('sky')} x1="0%" y1="0%" x2="70%" y2="100%">
    <Stop offset="0" stopColor="#E0EAF3"/><Stop offset=".36" stopColor="#F5F0E5"/>
    <Stop offset=".72" stopColor="#EEF1F6"/><Stop offset="1" stopColor="#F6F5EF"/>
   </LinearGradient>
   <RadialGradient id={id('nebula')} cx="64%" cy="40%" rx="63%" ry="65%">
    <Stop offset="0" stopColor="#D2C7E6" stopOpacity=".88"/>
    <Stop offset=".46" stopColor="#B7D8E8" stopOpacity=".55"/>
    <Stop offset="1" stopColor="#E8EDF5" stopOpacity="0"/>
   </RadialGradient>
   <RadialGradient id={id('sun')} cx="50%" cy="50%" rx="50%" ry="50%">
    <Stop offset="0" stopColor="#FFFFFF"/>
    <Stop offset=".14" stopColor="#FFFEF1"/>
    <Stop offset=".36" stopColor="#FFE5AF" stopOpacity=".95"/>
    <Stop offset=".74" stopColor="#EDC88D" stopOpacity=".31"/>
    <Stop offset="1" stopColor="#F8E1B9" stopOpacity="0"/>
   </RadialGradient>
   <RadialGradient id={id('bluePlanet')} cx="26%" cy="20%" rx="80%" ry="90%">
    <Stop offset="0" stopColor="#F1FCFC"/><Stop offset=".4" stopColor="#B6DEDE"/>
    <Stop offset=".72" stopColor="#83B5CC"/><Stop offset="1" stopColor="#638CA9"/>
   </RadialGradient>
   <RadialGradient id={id('goldPlanet')} cx="25%" cy="23%" rx="80%" ry="90%">
    <Stop offset="0" stopColor="#FFF9E6"/><Stop offset=".55" stopColor="#E8CC9D"/>
    <Stop offset="1" stopColor="#BE9B9D"/>
   </RadialGradient>
   <LinearGradient id={id('orbit')} x1="0%" y1="0%" x2="100%" y2="100%">
    <Stop offset="0" stopColor="#A4BBD7" stopOpacity="0"/>
    <Stop offset=".35" stopColor="#9CB8D1" stopOpacity=".8"/>
    <Stop offset=".68" stopColor="#CBA36A" stopOpacity=".74"/>
    <Stop offset="1" stopColor="#CBA36A" stopOpacity="0"/>
   </LinearGradient>
   <LinearGradient id={id('lowerSky')} x1="0%" y1="0%" x2="0%" y2="100%">
    <Stop offset="0" stopColor="#F6F5EF" stopOpacity="0"/>
    <Stop offset="1" stopColor="#F6F5EF" stopOpacity=".9"/>
   </LinearGradient>
  </Defs>
  <Rect width="390" height={h} fill={paint('sky')}/>
  <Ellipse cx="228" cy={sunY+70} rx="260" ry={hero?140:260} fill={paint('nebula')}/>
  <Path d={'M-26 '+(sunY+65)+' Q100 '+(sunY-55)+' 180 '+(sunY+12)+' T424 '+(sunY-38)} stroke="#B4C4E0" strokeOpacity=".43" strokeWidth="38" fill="none"/>
  <Path d={'M-16 '+(sunY+83)+' Q105 '+(sunY-30)+' 192 '+(sunY+38)+' T418 '+(sunY+9)} stroke="#FFF8EA" strokeOpacity=".72" strokeWidth="18" fill="none"/>
  <Ellipse cx="246" cy={sunY+25} rx="180" ry="48" transform={'rotate(-23 246 '+(sunY+25)+')'} stroke={paint('orbit')} strokeWidth="1.6" fill="none"/>
  <Ellipse cx="246" cy={sunY+25} rx="136" ry="31" transform={'rotate(27 246 '+(sunY+25)+')'} stroke="#A0B6CD" strokeOpacity=".64" strokeWidth="1" fill="none"/>
  <Circle cx="320" cy={planetY} r={hero?48:58} fill={paint('bluePlanet')}/>
  <Path d={'M276 '+(planetY-13)+' Q299 '+(planetY+3)+' 322 '+(planetY-10)+' T364 '+(planetY-21)} stroke="#E6F6F4" strokeOpacity=".55" strokeWidth="5" fill="none"/>
  <Path d={'M281 '+(planetY+14)+' Q309 '+(planetY+25)+' 337 '+(planetY+11)+' T361 '+(planetY+4)} stroke="#D8F0ED" strokeOpacity=".48" strokeWidth="3" fill="none"/>
  <Circle cx="114" cy={ringY} r="22" fill={paint('goldPlanet')}/>
  <Ellipse cx="114" cy={ringY} rx="36" ry="8" transform={'rotate(-22 114 '+ringY+')'} stroke="#B68A65" strokeOpacity=".7" strokeWidth="1.4" fill="none"/>
  <Circle cx="224" cy={sunY} r={hero?92:120} fill={paint('sun')}/>
  <Path d={'M224 '+(sunY-60)+' V'+(sunY+60)+' M164 '+sunY+' H284'} stroke="#FFFDF4" strokeOpacity=".9" strokeWidth="1.2"/>
  <Circle cx="224" cy={sunY} r="5" fill="#FFFFFF"/>
  {stars.map(([x,y],i)=><G key={i}>
   <Path d={'M'+(x-2.5)+' '+Math.round(y*h)+' H'+(x+2.5)+' M'+x+' '+(Math.round(y*h)-2.5)+' V'+(Math.round(y*h)+2.5)} stroke={i%3===0?'#BE975E':'#829FBC'} strokeOpacity=".65" strokeWidth=".7"/>
   <Circle cx={x} cy={Math.round(y*h)} r={i%3===0?1.5:.8} fill={i%3===0?'#FFFDF5':'#A6BBD1'}/>
  </G>)}
  {!hero?<Rect x="0" y={h*.63} width="390" height={h*.37} fill={paint('lowerSky')}/>:null}
 </Svg>;
}

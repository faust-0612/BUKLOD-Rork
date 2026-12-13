import React,{useCallback,useEffect,useRef} from 'react';
import {AppState,Pressable,type PressableProps} from 'react-native';
type Props=Omit<PressableProps,'onPress'|'onPressIn'|'onPressOut'|'onLongPress'|'delayLongPress'>&{onPress:()=>void};
/** One ordinary tap or a bounded repeat while held. Release, unmount, disabled
 * state and backgrounding stop repeat. Domain callbacks still validate budgets. */
export function KingdomHoldButton({onPress,disabled,...props}:Props){
 const latest=useRef(onPress);latest.current=onPress;
 const isDisabled=useRef(disabled);isDisabled.current=disabled;
 const held=useRef(false),timer=useRef<ReturnType<typeof setInterval>|null>(null);
 const stop=useCallback(()=>{if(timer.current!==null)clearInterval(timer.current);timer.current=null;},[]);
 useEffect(()=>{if(disabled)stop();return stop;},[disabled,stop]);
 return <Pressable {...props} disabled={disabled} delayLongPress={320}
  onPressIn={()=>{stop();held.current=false;}}
  onLongPress={()=>{
   if(isDisabled.current||AppState.currentState==='background'||AppState.currentState==='inactive')return;
   held.current=true;stop();latest.current();
   let count=0;
   timer.current=setInterval(()=>{
    if(isDisabled.current||AppState.currentState==='background'||AppState.currentState==='inactive'||++count>40){stop();return;}
    latest.current();
   },150);
  }}
  onPressOut={stop}
  onPress={()=>{if(!held.current&&!isDisabled.current)latest.current();held.current=false;}}
 />;
}

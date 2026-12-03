import { useEffect, useMemo, useRef } from 'react';
import { PanResponder, type View } from 'react-native';
import { kingdomDropCell } from './gestureRules.mjs';
type Cell={row:number;col:number};
type Config<T>={enabled:boolean;revision:unknown;size:number;padding:number;gap:number;
 onDrop:(source:T,cell:Cell)=>void;onDragStart?:(source:T)=>void;onCancel?:()=>void;};
/** A single stable responder; tap fallback stays on the child Pressable.
 * Never commit after a board revision, cancellation, pause, or unmount. */
export function useKingdomBoardDrop<T>(config:Config<T>){
 const latest=useRef(config);latest.current=config;
 const boardRef=useRef<View>(null);
 const mounted=useRef(true);
 const armed=useRef<{source:T;revision:unknown}|null>(null);
 const active=useRef<{source:T;revision:unknown}|null>(null);
 const invalid=useRef(false);
 const serial=useRef(0);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;serial.current++;};},[]);
 const arm=(source:T)=>{serial.current++;armed.current=latest.current.enabled?{source,revision:latest.current.revision}:null;};
 const disarm=()=>{armed.current=null;};
 const responder=useMemo(()=>PanResponder.create({
  onStartShouldSetPanResponder:()=>false,
  onMoveShouldSetPanResponderCapture:(_e,g)=>latest.current.enabled&&armed.current!==null&&g.numberActiveTouches===1&&Math.hypot(g.dx,g.dy)>10,
  onPanResponderGrant:()=>{
   active.current=armed.current;armed.current=null;invalid.current=false;
   if(active.current)latest.current.onDragStart?.(active.current.source);
  },
  onPanResponderMove:(_e,g)=>{if(g.numberActiveTouches>1)invalid.current=true;},
  onPanResponderRelease:(event,g)=>{
   const drag=active.current;active.current=null;armed.current=null;
   const token=++serial.current;
   if(!drag||invalid.current||g.numberActiveTouches>1){latest.current.onCancel?.();return;}
   const x=Number.isFinite(event.nativeEvent.pageX)?event.nativeEvent.pageX:g.moveX;
   const y=Number.isFinite(event.nativeEvent.pageY)?event.nativeEvent.pageY:g.moveY;
   const board=boardRef.current;
   if(!board){latest.current.onCancel?.();return;}
   board.measure((_x,_y,width,height,pageX,pageY)=>{
    const c=latest.current;
    if(!mounted.current||serial.current!==token||!c.enabled||c.revision!==drag.revision)return;
    const cell=kingdomDropCell(x,y,{x:pageX,y:pageY,width,height},c.size,c.padding,c.gap);
    if(cell)c.onDrop(drag.source,cell);else c.onCancel?.();
   });
  },
  onPanResponderTerminate:()=>{serial.current++;active.current=null;armed.current=null;latest.current.onCancel?.();},
  onPanResponderTerminationRequest:()=>true,
 }),[]);
 return {boardRef,arm,disarm,panHandlers:responder.panHandlers};
}

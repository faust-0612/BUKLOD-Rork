import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { getOfflineCache, setOfflineCache } from '@/lib/offlineCache';
import { retryStoppedAction, subscribeOfflineQueue, type OfflineQueueItem } from '@/lib/offlineSyncQueue';
import {
  queueWallAction, subscribeWallReceipts, wallJob,
  type WallAck, type WallAction, type WallPoll,
} from '@/lib/communityWallReplay';

export type PendingWallAction = { item: OfflineQueueItem; action: WallAction; failed: boolean };

// One subscription per screen, never per card. The account and scope are
// checked during render as well as when delayed storage reads complete.
export function useWallPending(owner: string, scopeId: string|null, onAck:(ack:WallAck)=>void) {
  const [snapshot,setSnapshot] = useState<{key:string;rows:PendingWallAction[]}|null>(null);
  const key=JSON.stringify([owner,scopeId]);
  const listener=useRef({key,onAck});
  listener.current={key,onAck};
  useEffect(()=>{
    if(!owner)return;
    let alive=true;
    const unsubscribe=subscribeOfflineQueue(({items})=>{
      if(!alive)return;
      const rows:PendingWallAction[]=[];
      for(const item of items){
        const job=wallJob(item,owner,scopeId);
        if(!job)continue;
        rows.push({item,action:job.action,failed:item.nextAttemptAt===Number.MAX_SAFE_INTEGER || item.attempts>=item.maxAttempts});
      }
      setSnapshot({key,rows});
    });
    const unsubscribeReceipts=subscribeWallReceipts(ack=>{
      if(alive && listener.current.key===key && owner===ack.owner && (ack.action.scopeId??null)===scopeId) {
        listener.current.onAck(ack);
      }
    });
    return ()=>{alive=false;unsubscribe();unsubscribeReceipts();};
  },[key,owner,scopeId]);
  return snapshot?.key===key ? snapshot.rows : EMPTY;
}
const EMPTY:PendingWallAction[]=[];

export function WallPendingList({pending,postId}:{pending:PendingWallAction[];postId?:string}){
  const {theme}=useBuklodTheme();
  const {online,syncNow}=useNetwork();
  const [expanded,setExpanded]=useState(false);
  const retry=async(item:OfflineQueueItem)=>{
    try{
      if(online && item.userId && await retryStoppedAction(item.userId,item))
        await syncNow({userId:item.userId,maxItems:4});
    }catch{Alert.alert('Wall','Could not retry. Your saved action is still on this device.');}
  };
  const relevant=pending.filter(({action})=>postId ?
    action.kind!=='post' && action.postId===postId && (action.kind==='comment'||(action.kind==='reaction'&&action.commentId)) :
    action.kind==='post'||(action.kind==='reaction'&&!action.commentId)||action.kind==='vote');
  if(!relevant.length)return null;
  return <View accessibilityLiveRegion="polite" style={{marginVertical:5,gap:4}}>
    {(expanded ? relevant : relevant.slice(-3)).map(({action,item,failed})=>
      <View key={item.id} style={{backgroundColor:theme.surfaceMuted,padding:10,borderRadius:12}}>
        <Text style={{fontWeight:'800',fontSize:12,color:theme.textPrimary}}>
          {action.kind==='post' ? (action.photoBytes ? 'Photo post' : 'Post') : action.kind==='comment' ?
            (action.parentId?'Reply':'Comment') : action.kind==='vote'?'Vote':'Reaction'}
          {failed?' · Not sent · Saved for review':' · Pending sync'}
        </Text>
        <Text numberOfLines={3} style={{color:theme.textMuted,fontSize:14}}>
          {action.kind==='post'||action.kind==='comment' ? action.body :
            action.kind==='vote' ? action.options[action.desired] : action.desired??'Remove reaction'}
        </Text>
        {failed && online && <Pressable accessibilityRole="button" onPress={()=>void retry(item)}>
          <Text style={{color:theme.accent,fontWeight:'700',padding:10}}>Retry saved action</Text>
        </Pressable>}
      </View>)}
    {relevant.length>3 && <Pressable accessibilityRole="button" onPress={()=>setExpanded(!expanded)}>
      <Text style={{color:theme.textMuted,padding:10}}>{expanded?'Show fewer actions':`Show ${relevant.length-3} more saved actions`}</Text>
    </Pressable>}
  </View>;
}

export function WallPollCard({owner,poll,pending}:{owner:string;poll:WallPoll;pending:PendingWallAction[]}){
  const {theme}=useBuklodTheme();
  const {online,syncNow}=useNetwork();
  const busy=useRef(false);
  const queued=pending.find(({action})=>action.kind==='vote' && action.postId===poll.post_id);
  const selected=queued && !queued.failed && queued.action.kind==='vote' ? queued.action.desired : poll.my_vote;
  const vote=async(desired:number)=>{
    if(!owner || queued || busy.current || selected===desired)return;
    busy.current=true;
    try{
      await queueWallAction(owner,{kind:'vote',postId:poll.post_id,desired,before:poll.my_vote,options:poll.options});
      if(online)void syncNow({userId:owner,maxItems:4}).catch(()=>undefined);
    }catch{ Alert.alert('Vote','Could not save the vote on this device. Your previous choice is unchanged.'); }
    finally{ busy.current=false; }
  };
  return <View style={{gap:6,paddingVertical:8}}>
    <Text style={{fontSize:12,fontWeight:'800',color:theme.accent}}>
      BUKLOD Pulse{poll.options.length===2?' · Versus':''}{queued ? (queued.failed?' · Could not confirm':' · Pending') : ''}
    </Text>
    {poll.options.map((option,index)=>
      <Pressable key={index} accessibilityRole="radio" accessibilityState={{selected:selected===index,disabled:!!queued}}
        disabled={!!queued} onPress={()=>void vote(index)}
        style={{flexDirection:'row',gap:8,padding:11,minHeight:44,alignItems:'center',borderRadius:12,
          borderWidth:1,borderColor:selected===index?theme.accent:theme.border,backgroundColor:selected===index?theme.accentSoft:theme.surface}}>
        <Text style={{flex:1,color:theme.textPrimary,fontSize:14,fontWeight:'700'}}>{selected===index?'✓ ':''}{option}</Text>
        <Text style={{color:theme.textMuted}}>{poll.counts[index]}</Text>
      </Pressable>)}
  </View>;
}

type Reading = {marks:string[]; last:string};
const emptyReading:Reading={marks:[],last:''};
// Store identifiers only. A saved entry can open only from the current
// authorized pool, never via cached content after revocation or expiry.
export function useWallReading(owner:string,location:string|null,mode:string) {
  const id='wall-reading:'+String(location??'all')+':'+mode;
  const key=owner+':'+id;
  const [page,setPage]=useState<{key:string;value:Reading}|null>(null);
  const state=useRef({key:'',value:emptyReading});
  const tail=useRef(Promise.resolve());
  const position=useRef('');
  const save=useCallback((value:Reading)=>{
    if(!owner||state.current.key!==key)return;
    state.current={key,value};
    tail.current=tail.current.then(()=>setOfflineCache(id,value,{userId:owner,ttlMs:7*86400000})).catch(()=>undefined);
  },[id,key,owner]);
  useEffect(()=>{
    if(!owner)return;
    let active=true;
    position.current='';
    state.current={key:'',value:emptyReading};
    void tail.current.then(()=>getOfflineCache<Reading>(id,{userId:owner})).then(cached=>{
      if(!active)return;
      const value={marks:Array.isArray(cached?.data?.marks)?cached.data.marks.filter(m=>typeof m==='string').slice(0,50):[],
        last:typeof cached?.data?.last==='string'?cached.data.last:''};
      state.current={key,value};setPage({key,value});
    });
    return ()=>{active=false;if(position.current)save({...state.current.value,last:position.current});};
  },[id,key,owner,save]);
  const toggle=(postId:string)=>{
    if(state.current.key!==key)return;
    const current=state.current.value;
    const marks=current.marks.includes(postId) ? current.marks.filter(v=>v!==postId) : [postId,...current.marks].slice(0,50);
    const value={...current,marks};save(value);setPage({key,value});
  };
  const remember=useCallback(()=>{
    if(position.current && state.current.key===key && position.current!==state.current.value.last){
      const value={...state.current.value,last:position.current};
      save(value);setPage({key,value});
    }
  },[key,save]);
  return { ...(page?.key===key?page.value:emptyReading),position,toggle,remember };
}

import React,{useCallback,useState} from 'react';
import {router,useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {fetchScopeHomeSummary} from '@/lib/buklodScopeMembers';
import {withBuklodTimeout} from '@/lib/buklodAsyncTimeout';
import {scopeJoinRequestTarget} from '@/lib/buklodScopeActionRoute';
import BuklodScopeActionCenterSlot from '@/components/BuklodScopeActionCenterSlot';

export default function BuklodClusterJoinRequestAction({scopeId,viewerId}:{scopeId:string;viewerId:string}) {
  const [count,setCount]=useState(0);
  useFocusEffect(useCallback(()=>{
    let active=true;
    setCount(0);
    void (async()=>{
      try {
        const {data:{session}}=await supabase.auth.getSession();
        if(!active||session?.user.id!==viewerId)return;
        const summary=await withBuklodTimeout(fetchScopeHomeSummary(scopeId),7000,'Cluster join request summary');
        if(active&&Number.isSafeInteger(summary.pending_join_requests)&&summary.pending_join_requests>0)
          setCount(summary.pending_join_requests);
      } catch { /* No invented pending counts when the source is unavailable. */ }
    })();
    return()=>{active=false;};
  },[scopeId,viewerId]));
  const target=scopeJoinRequestTarget(scopeId,'CLUSTER');
  if(!target||!count)return null;
  return <BuklodScopeActionCenterSlot items={[{id:'join-requests',title:`${count} pending join request(s)`,subtitle:'Tap to review membership requests.',tone:'warning',onPress:()=>router.push(target.path as any)}]}/>;
}

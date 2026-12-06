import { subscribeConnectRead } from '@/lib/connectReadSync';
import { isBuklodConnectStandalone, connectStandaloneNotificationPath, CONNECT_ALERT_KINDS, isConnectStandaloneAlertKind, isConnectStandaloneTransportKind } from '@/lib/buklodConnectStandalone';
import {createContext,ReactNode,useCallback,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Alert,AppState,InteractionManager,Platform} from 'react-native';
import * as Notifications from 'expo-notifications';
import {router} from 'expo-router';
import {supabase} from '@/lib/supabase';
import {useAuth} from '@/providers/AuthProvider';
import {useBuklodScope} from '@/providers/BuklodScopeProvider';
import {registerPushToken} from '@/lib/pushNotifications';
import { emitBuklodEmergencySignal, isBuklodEmergencyId } from '@/lib/buklodEmergencySignal';
import { FAITH_NOTIFICATION_PATTERNS, isFaithNotificationKind } from '@/lib/buklodFaithNotificationPolicy';
import { classifyBuklodNotificationSound, isBuklodMessageThreadOpen, playBuklodCue } from '@/lib/buklodSounds';
import { syncScopeSelection } from '@/lib/buklodScopeRoute';
import { resolveBuklodNotificationTarget } from '@/lib/buklodNotificationNavigation';
import { isConnectMessageNotification, notifyConnectInboxChanged } from '@/lib/connectInboxSignal';
import { runClusterJoinNotificationAction } from '@/lib/clusterJoinNotificationAction';
import {
  CLUSTER_JOIN_APPROVE_ACTION,
  CLUSTER_JOIN_DECLINE_ACTION,
} from '@/lib/clusterJoinNotification';
import {
  BUKLOD_MESSAGE_REPLY_ACTION,
  BUKLOD_MESSAGE_REPLY_CATEGORY,
  sendBuklodNotificationQuickReply,
} from '@/lib/buklodNotificationQuickReply';

type Ctx={unreadCount:number;refreshUnread:()=>Promise<void>;markAllRead:()=>Promise<void>};
const Context=createContext<Ctx|undefined>(undefined);
/* PATCH_171C_PUSH_CHANNEL_V2 */
// Fail closed for faith pushes until this account's preference loads.
let showFaithNotifications = false;
Notifications.setNotificationHandler({handleNotification:async n=>{
 const kind=String(n.request.content.data?.kind||'');
 // Normal PTT pushes wake receivers but are not social alerts.
 const visible=(showFaithNotifications || !isFaithNotificationKind(kind)) && kind!=='ptt_incoming' && (!isBuklodConnectStandalone || isConnectStandaloneTransportKind(kind));
 return {
  shouldShowBanner:visible,
  shouldShowList:visible,
  shouldPlaySound:visible && ['community_emergency','ptt_sos','ptt_priority','ptt_incoming'].includes(kind),
  shouldSetBadge:visible,
 } as any;
}});

export function NotificationProvider({children}:{children:ReactNode}){
 const {user}=useAuth();
 const {scopes,selectScope,activeScope,loading:scopesLoading}=useBuklodScope();
 const [unreadSnapshot,setUnreadSnapshot]=useState({key:'',count:0});
 const faithEnabled=activeScope?.show_faith_content===true;
 const accountKey=(user?.id??'')+':'+String(faithEnabled);
 const accountKeyRef=useRef(accountKey);
 accountKeyRef.current=accountKey;
 const countSequence=useRef(0);
 const unreadCount=unreadSnapshot.key===accountKey?unreadSnapshot.count:0;
 useEffect(()=>{showFaithNotifications=faithEnabled;return()=>{showFaithNotifications=false}},[faithEnabled]);
 useEffect(()=>{
  if(!user?.id)return;
  const task=InteractionManager.runAfterInteractions(()=>{
   void registerPushToken(user.id).catch(e=>console.warn('BUKLOD push registration',e));
  });
  return()=>{task.cancel()};
 },[user?.id]);
 const badge=useCallback(async(n:number)=>{try{await Notifications.setBadgeCountAsync(n)}catch(e){console.warn('Notification badge',e)}},[]);
 const refreshUnread=useCallback(async()=>{
  if(accountKeyRef.current!==accountKey)return;
  const sequence=++countSequence.current;
  if(!user?.id){setUnreadSnapshot({key:accountKey,count:0});await badge(0);return}
  let query=supabase.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',user.id).is('read_at',null).neq('kind','ptt_incoming');
  if(isBuklodConnectStandalone)query=query.in('kind',[...CONNECT_ALERT_KINDS]);
  if(!faithEnabled){for(const pattern of FAITH_NOTIFICATION_PATTERNS){query=query.not('kind','ilike',pattern)}}
  const {count,error}=await query;
  if(sequence!==countSequence.current||accountKeyRef.current!==accountKey)return;
  if(error){console.warn('Notification count',error.message);return}const n=count??0;setUnreadSnapshot({key:accountKey,count:n});await badge(n);
 },[user?.id,badge,faithEnabled,accountKey]);
 const markAllRead=useCallback(async()=>{if(!user?.id)return;let query=supabase.from('notifications').update({read_at:new Date().toISOString()}).eq('user_id',user.id).is('read_at',null);if(isBuklodConnectStandalone)query=query.in('kind',[...CONNECT_ALERT_KINDS]);const {error}=await query;if(error)throw error;await refreshUnread()},[user?.id,refreshUnread]);

 const openNotification=useCallback(async(kind:string,data:any)=>{
  if(isBuklodConnectStandalone && !isConnectStandaloneTransportKind(kind))return;
  if(!faithEnabled && isFaithNotificationKind(kind)){router.replace((isBuklodConnectStandalone ? '/connect' : '/hub') as any);return;}
  if(kind==='community_emergency'&&data?.help_request_id){
   const id = data.help_request_id;
   if(isBuklodEmergencyId(id)){
    const delivered = emitBuklodEmergencySignal({ incidentId:id, origin:'recipient' });
    // Leave the current draft/screen intact when the global R2 SOS host
    // is ready. A cold launch may receive a push BEFORE it subscribes:
    // restore the locked R1 Community deep link only as a fallback.
    // The host still verifies canonical recipient, active SOS and proximity.
    if(!delivered){
     router.push((isBuklodConnectStandalone ? '/notifications' : `/buklod?help_request_id=${encodeURIComponent(id)}`) as any);
    }
    return;
   }
   // Malformed/untrusted push data never reaches an incident route.
   router.push('/notifications' as any);
   return;
  }

  const target=resolveBuklodNotificationTarget(kind,data,{scopes});

  const destination = connectStandaloneNotificationPath(target?.path);
  if(!destination){
   router.push('/notifications' as any);
   return;
  }

  if(target?.scopeId){
   await syncScopeSelection(selectScope,target.scopeId,activeScope?.scope_id);
  }

  router.push(destination as any);
 },[scopes,selectScope,activeScope?.scope_id,faithEnabled]);

 /* PERF_STARTUP_R1: channel + permission work after first interactions */
 useEffect(()=>{
  let cancelled=false;
  const task=InteractionManager.runAfterInteractions(()=>{
   void (async()=>{
    if(cancelled)return;
    try{
     if(Platform.OS==='android')await Notifications.setNotificationChannelAsync('buklod-activity-v2',{
      name:'BUKLOD Activity Alerts',
      importance:Notifications.AndroidImportance.MAX,
      vibrationPattern:[0,250,250,250],
      enableVibrate:true,
      showBadge:true
     });
     if(Platform.OS!=='web'){
      await Notifications.setNotificationCategoryAsync('buklod_cluster_join_request',[
       {identifier:CLUSTER_JOIN_APPROVE_ACTION,buttonTitle:'Approve',options:{opensAppToForeground:true}},
       {identifier:CLUSTER_JOIN_DECLINE_ACTION,buttonTitle:'Decline',options:{opensAppToForeground:true,isDestructive:true}},
      ]);
      await Notifications.setNotificationCategoryAsync('buklod_cluster_invite',[
       {identifier:CLUSTER_JOIN_APPROVE_ACTION,buttonTitle:'Accept',options:{opensAppToForeground:true}},
       {identifier:CLUSTER_JOIN_DECLINE_ACTION,buttonTitle:'Decline',options:{opensAppToForeground:true,isDestructive:true}},
      ]);
      await Notifications.setNotificationCategoryAsync(BUKLOD_MESSAGE_REPLY_CATEGORY, [
       {
        identifier: BUKLOD_MESSAGE_REPLY_ACTION,
        buttonTitle: 'Reply',
        options: { opensAppToForeground: true },
        textInput: { placeholder: 'Write your reply', submitButtonTitle: 'Send' },
       },
      ]);
     }
     const p=await Notifications.getPermissionsAsync();
     if(!cancelled && p.status!=='granted')await Notifications.requestPermissionsAsync();
    }catch(e){console.warn('Notification permission',e)}
   })();
  });
  return()=>{cancelled=true;task.cancel()};
 },[]);
 useEffect(()=>{
  const task=InteractionManager.runAfterInteractions(()=>{
   void refreshUnread();
  });
  return()=>{task.cancel()};
 },[refreshUnread]);

 /* BUKLOD_5K_SCALE_R1_NOTIFICATION_NO_CDC
  * Remote push is already the user-visible notification source, so keeping
  * one Postgres Changes subscription open for every signed-in member was
  * unnecessary database pressure. Refresh the authoritative unread count
  * on foreground, and coalesce confirmed reads and pushes into authoritative counts.
  */
 useEffect(()=>{
  if(!user?.id)return;

  let timer:ReturnType<typeof setTimeout>|undefined;
  const scheduleUnread=()=>{
   if(accountKeyRef.current!==accountKey)return;
   ++countSequence.current;
   if(timer)return;
   timer=setTimeout(()=>{timer=undefined;void refreshUnread();},150);
  };
  const offRead=subscribeConnectRead(id=>{
   if(id!==user.id)return;
   scheduleUnread();
  });
  const appStateSub=AppState.addEventListener('change',state=>{
   if(state==='active')void refreshUnread();
  });

  const receivedSub=Notifications.addNotificationReceivedListener(notification=>{
   const data:any=notification.request.content.data||{};
   const kind=String(data.kind||'');
   // Background PTT wake-up pushes must not inflate the app's unread badge.
   if(kind==='ptt_incoming')return;
   if(!faithEnabled && isFaithNotificationKind(kind))return;
   if(isBuklodConnectStandalone && !isConnectStandaloneAlertKind(kind))return;
   // Push can announce new threads before known-thread subscriptions exist.
   // Authenticated inbox RPC remains the sole source of conversation data.
   if(isConnectMessageNotification(kind)) notifyConnectInboxChanged(user.id);
   // Push delivery can be duplicated or delayed until after the room was read.
   // Only an authoritative count may change the alert badge.
   scheduleUnread();
   if(['community_emergency','ptt_sos','ptt_priority','ptt_incoming'].includes(kind)) return;
   const cue=classifyBuklodNotificationSound(kind);
   const threadId=String(data.conversation_id||data.thread_id||data.scope_id||'');
   if(cue && !(cue==='message' && isBuklodMessageThreadOpen(threadId))) {
    void playBuklodCue(cue);
   }
  });

  return()=>{
   offRead();
   if(timer)clearTimeout(timer);
   appStateSub.remove();
   receivedSub.remove();
  };
 },[user?.id,refreshUnread,badge,faithEnabled,accountKey]);

 /* PATCH_171B_COLD_START_NOTIFICATION_RESPONSE */
 useEffect(()=>{
  // Keep the cold-start response until scope membership/type is hydrated;
  // otherwise a Cluster/Organization post can be mistaken for a public post.
  if(!user?.id || scopesLoading)return;
  let active=true;
  const handled=new Set<string>();

  const openResponse=(
   r:Notifications.NotificationResponse|null|undefined
  )=>{
   if(!active||!r)return;

   const requestId=
    r.notification.request.identifier||'unknown';

   const actionId=
    r.actionIdentifier||
    Notifications.DEFAULT_ACTION_IDENTIFIER;

   const key=`${requestId}:${actionId}`;

   if(handled.has(key))return;
   handled.add(key);

   const d:any=
    r.notification.request.content.data||{};

   if(isBuklodConnectStandalone && !isConnectStandaloneTransportKind(String(d.kind||'')))return;

   // The PTT bootstrap handles STOP transport action. Authenticated route
   // ownership stays here so duty actions never open the generic inbox.
   if(String(d.kind||'')==='ptt_duty'){
    if(actionId!=='PTT_STOP'){
     void openNotification('ptt_duty',{...d,route:'/personal-home/ptt'})
      .catch(()=>undefined);
    }
    return;
   }

   if(actionId===BUKLOD_MESSAGE_REPLY_ACTION){
    const text=String(r.userText??'').trim();
    if(!text){
     void openNotification(String(d.kind||'general'),d).catch(()=>undefined);
     return;
    }
    void sendBuklodNotificationQuickReply({
     userId:user.id,
     kind:String(d.kind||''),
     data:d,
     notificationId:String(d.notification_id||requestId),
     text,
    }).then(()=>{
     void Notifications.dismissNotificationAsync(requestId).catch(()=>undefined);
    }).catch((error:any)=>{
     Alert.alert(
      'Reply not confirmed',
      `${error?.message||'Please check the conversation before retrying.'} Open the conversation to verify before sending again.`,
     );
     void openNotification(String(d.kind||'general'),d).catch(()=>undefined);
    });
    return;
   }

   if(
    actionId===CLUSTER_JOIN_APPROVE_ACTION||
    actionId===CLUSTER_JOIN_DECLINE_ACTION
   ){
    void runClusterJoinNotificationAction({
     kind:String(d.kind||''),
     data:d,
     approve:actionId===CLUSTER_JOIN_APPROVE_ACTION,
    }).catch(()=>{
     void openNotification(String(d.kind||'general'),d);
    });
    return;
   }

   void openNotification(
     String(d.kind||'general'),
     d
   ).catch((error)=>{
    console.warn('Notification route:',error);
    router.push('/notifications' as any);
   });
  };

  const initial=
   Notifications.getLastNotificationResponse();

  if(initial){
   openResponse(initial);
   Notifications.clearLastNotificationResponse();
  }

  const sub=
   Notifications.addNotificationResponseReceivedListener(
    r=>{
     openResponse(r);
     Notifications.clearLastNotificationResponse();
    }
   );

  return()=>{
   active=false;
   sub.remove();
  };
 },[openNotification,user?.id,scopesLoading]);
 const value=useMemo(()=>({unreadCount,refreshUnread,markAllRead}),[unreadCount,refreshUnread,markAllRead]);
 return <Context.Provider value={value}>{children}</Context.Provider>
}
export function useNotifications(){const v=useContext(Context);if(!v)throw new Error('useNotifications must be used inside NotificationProvider');return v}


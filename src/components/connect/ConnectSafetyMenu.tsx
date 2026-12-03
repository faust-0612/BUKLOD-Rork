import React, { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { readConnectSafety, setConnectBlock, type ConnectSafetyState } from '@/lib/connectSafety';
import { useConnectTheme } from '@/providers/ConnectThemeProvider';
type Props={peer:string; onReport:()=>void; onState:(state:ConnectSafetyState|null)=>void};
export default function ConnectSafetyMenu({peer,onReport,onState}:Props){
  const {theme}=useConnectTheme();
  const [visible,setVisible]=useState(false);
  const [state,setState]=useState<ConnectSafetyState|null>(null);
  const [busy,setBusy]=useState(false);
  const seq=useRef(0);
  const load=async()=>{const n=++seq.current;try{const v=await readConnectSafety(peer);if(n===seq.current){setState(v);onState(v);}}catch{if(n===seq.current){setState(null);onState(null);}}};
  useEffect(()=>{setState(null);onState(null);void load();return()=>{seq.current++;};},[peer]);
  const change=async()=>{if(!state||busy)return;setBusy(true);const n=++seq.current;try{const v=await setConnectBlock(peer,!state.blocked_by_me);if(n===seq.current){setState(v);onState(v);setVisible(false);}}catch{if(n===seq.current)Alert.alert('Safety','Unable to update block. Reconnect and try again.');}finally{if(n===seq.current)setBusy(false);}};
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Conversation safety" onPress={()=>{setVisible(true);void load();}} style={{padding:8}}><MaterialCommunityIcons name="shield-account-outline" color={theme.accent} size={23}/></Pressable>
    <Modal visible={visible} transparent animationType="fade" onRequestClose={()=>setVisible(false)}>
      <View style={{flex:1,justifyContent:'center',padding:20,backgroundColor:'rgba(0,0,0,0.45)'}}>
        <View style={{backgroundColor:theme.surface,borderRadius:18,padding:20,gap:12}}>
          <Text style={{color:theme.textPrimary,fontSize:19,fontWeight:'800'}}>Conversation safety</Text>
          <Text style={{color:theme.textPrimary}}>{state?.blocked_by_me?'You blocked this account.':state?.contact_allowed===false?'Direct contact is unavailable.':state?'Blocking prevents new direct messages.':'Safety status unavailable. Reconnect to check.'}</Text>
          <Pressable accessibilityRole="button" disabled={!state||busy} onPress={()=>void change()} style={{padding:12,opacity:!state||busy?0.5:1}}><Text style={{color:theme.accent,fontWeight:'800'}}>{state?.blocked_by_me?'Unblock user':'Block user'}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={()=>{setVisible(false);onReport();}} style={{padding:12}}><Text style={{color:theme.textPrimary,fontWeight:'800'}}>Report user</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={()=>setVisible(false)} style={{padding:12}}><Text style={{color:theme.textPrimary}}>Close</Text></Pressable>
        </View>
      </View>
    </Modal>
  </>;
}

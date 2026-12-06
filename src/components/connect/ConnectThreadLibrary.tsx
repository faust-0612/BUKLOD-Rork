import React, {useMemo, useState, useEffect} from 'react';
import {Modal, View, Text, TextInput, FlatList, Pressable, SafeAreaView} from 'react-native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {useConnectTheme} from '@/providers/ConnectThemeProvider';
import {connectLibraryRows, type ConnectLibraryMessage, type ConnectLibraryMode} from '@/lib/connectThreadLibrary';
type Props = { visible: boolean; messages: ConnectLibraryMessage[]; hasOlder: boolean; loadingOlder: boolean; offline?: boolean; onLoadOlder: () => void; onClose: () => void; onSelect: (id: string) => void };
const TABS: {key:ConnectLibraryMode; label:string}[] = [{key:'search',label:'Search'},{key:'media',label:'Media'},{key:'files',label:'Files'},{key:'links',label:'Links'}];
export function ConnectThreadLibrary({visible,messages,hasOlder,loadingOlder,offline=false,onLoadOlder,onClose,onSelect}:Props) {
  const {theme}=useConnectTheme();
  const [mode,setMode]=useState<ConnectLibraryMode>('search');
  const [query,setQuery]=useState('');
  useEffect(()=>{ if (!visible) {setQuery(''); setMode('search');} },[visible]);
  const rows=useMemo(()=>visible ? connectLibraryRows(messages,mode,query) : [],[messages,mode,query,visible]);
  if(!visible)return null;
  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={{flex:1,backgroundColor:theme.surface}}>
      <View style={{flexDirection:'row',alignItems:'center',padding:12,gap:8}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close search" onPress={onClose} style={{width:44,height:44,justifyContent:'center',alignItems:'center'}}><MaterialCommunityIcons name="arrow-left" size={24} color={theme.textPrimary}/></Pressable>
        <Text style={{flex:1,fontSize:18,fontWeight:'700',color:theme.textPrimary}}>Conversation library</Text>
      </View>
      <TextInput value={query} onChangeText={setQuery} placeholder="Search loaded messages" placeholderTextColor={theme.textMuted} accessibilityLabel="Search conversation" autoCorrect={false} style={{marginHorizontal:14,padding:12,borderWidth:1,borderColor:theme.border,borderRadius:12,color:theme.textPrimary}} />
      <View style={{flexDirection:'row',padding:12,gap:6}}>
        {TABS.map(tab=><Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{selected:mode===tab.key}} onPress={()=>setMode(tab.key)} style={{flex:1,alignItems:'center',paddingVertical:12,borderBottomWidth:2,borderColor:mode===tab.key?theme.accent:theme.border}}><Text style={{color:mode===tab.key?theme.accent:theme.textPrimary,fontWeight:'600'}}>{tab.label}</Text></Pressable>)}
      </View>
      <Text style={{paddingHorizontal:14,paddingBottom:8,color:theme.textMuted}}>{offline?'Offline: search saved messages on this device. Reconnect to load older history.':'Loaded messages only. Load earlier messages to expand results.'}</Text>
      <FlatList data={rows} keyExtractor={item=>item.row.id} keyboardShouldPersistTaps="handled"
        renderItem={({item})=><Pressable accessibilityRole="button" accessibilityLabel="Jump to message" onPress={()=>onSelect(item.row.id)} style={{padding:14,borderBottomWidth:1,borderColor:theme.border}}>
          <Text numberOfLines={3} style={{color:theme.textPrimary,fontWeight:'600'}}>{item.row.attachment_name || item.plain || (item.media?'Media':'Attachment')}</Text>
          {mode==='links' && <Text numberOfLines={2} style={{color:theme.accent}}>{item.links.join(' · ')}</Text>}
          <Text style={{color:theme.textMuted,fontSize:12,marginTop:4}}>{new Date(item.row.created_at).toLocaleString()}</Text>
        </Pressable>}
        ListEmptyComponent={<Text style={{padding:20,color:theme.textMuted}}>{mode==='search'&&!query.trim()?'Enter a word or phrase.':'No matching loaded messages.'}</Text>}
        ListFooterComponent={hasOlder&&!offline?<Pressable accessibilityRole="button" disabled={loadingOlder} onPress={onLoadOlder} style={{padding:16,alignItems:'center'}}><Text style={{color:theme.accent,fontWeight:'700'}}>{loadingOlder?'Loading…':'Load earlier messages'}</Text></Pressable>:null}/>
    </SafeAreaView>
  </Modal>;
}

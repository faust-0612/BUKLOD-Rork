import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';
import {Platform} from 'react-native';
import {createWallOutboxStage} from '@/lib/buklodWallOutboxStage';

// No AsyncStorage fallback, no public media directory, no native package additions.
// Standby foundation: callers must verify current account before every operation.
let instance:ReturnType<typeof createWallOutboxStage>|null=null;
export function getNativeWallOutbox(){
 if(Platform.OS==='web'||!FileSystem.documentDirectory)throw Error('Private native upload storage is unavailable.');
 if(instance)return instance;
 instance=createWallOutboxStage({
  read:key=>SecureStore.getItemAsync(key),
  write:(key,value)=>SecureStore.setItemAsync(key,value),
  remove:key=>SecureStore.deleteItemAsync(key),
 },{
  stat:async uri=>{const info=await FileSystem.getInfoAsync(uri);return info.exists&&!info.isDirectory?Number(info.size??0):null;},
  mkdir:uri=>FileSystem.makeDirectoryAsync(uri,{intermediates:true}),
  copy:(from,to)=>FileSystem.copyAsync({from,to}),
  removeTree:uri=>FileSystem.deleteAsync(uri,{idempotent:true}),
 },FileSystem.documentDirectory+'buklod-wall-outbox/v1/');
 return instance;
}

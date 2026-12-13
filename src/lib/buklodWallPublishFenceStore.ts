import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {Platform} from 'react-native';
import {createWallPublishCheckpoint} from '@/lib/buklodWallPublishFence';

// Native device storage only. Web retains existing non-durable publish behavior.
const checkpoint=createWallPublishCheckpoint({
  read:key=>SecureStore.getItemAsync(key),
  write:(key,value)=>SecureStore.setItemAsync(key,value),
  remove:key=>SecureStore.deleteItemAsync(key),
});
export const readWallPublishCheckpoint=(owner:string)=>Platform.OS==='web'?Promise.resolve(null):checkpoint.read(owner);
export async function beginWallPublishCheckpoint(owner:string):Promise<string|null>{
  if(Platform.OS==='web')return null;
  const operationId=Crypto.randomUUID();
  await checkpoint.begin(owner,operationId);
  return operationId;
}
export const clearWallPublishCheckpoint=(owner:string,operationId:string)=>checkpoint.clear(owner,operationId);

export const acknowledgeWallPublishCheckpoint=(owner:string,operationId:string)=>checkpoint.acknowledge(owner,operationId);
export const finishWallPublishCheckpoint=(owner:string,operationId:string)=>checkpoint.finish(owner,operationId);

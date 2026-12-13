import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/lib/supabase';
import { diaryText, diaryHtml, type JourneyEntry } from './model';

export async function exportJourney(userId:string,rows:JourneyEntry[],format:'txt'|'json'|'html') {
  const {data,error}=await supabase.auth.getSession();
  if(error||data.session?.user.id!==userId) throw new Error('Account changed. Export canceled.');
  const body=format==='json'?JSON.stringify({version:1,entries:rows},null,2):format==='html'?diaryHtml(rows):diaryText(rows);
  const mime=format==='json'?'application/json':format==='html'?'text/html':'text/plain';
  const name='BUKLOD-My-Journey-'+Crypto.randomUUID()+'.'+format;
  if(Platform.OS==='web'){
    const url=URL.createObjectURL(new Blob([body],{type:mime+';charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);return;
  }
  if(!FileSystem.cacheDirectory||!(await Sharing.isAvailableAsync())) throw new Error('File sharing unavailable.');
  const path=FileSystem.cacheDirectory+name;
  try {
    await FileSystem.writeAsStringAsync(path,body,{encoding:FileSystem.EncodingType.UTF8});
    const current=await supabase.auth.getSession();
    if(current.error||current.data.session?.user.id!==userId) throw new Error('Account changed. Export canceled.');
    await Sharing.shareAsync(path,{mimeType:mime,dialogTitle:'Export private My Journey diary'});
  } finally { await FileSystem.deleteAsync(path,{idempotent:true}).catch(()=>{}); }
}

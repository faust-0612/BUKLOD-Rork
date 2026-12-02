import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useBuklodTheme } from '@/providers/BuklodThemeProvider';
import { useAuth } from '@/providers/AuthProvider';
import { OPEN_DISCIPLESHIP, discipleshipResourceLabel } from '@/lib/buklodOpenDiscipleship';

type Entry = {id:string;title:string;description:string;category:string;source_attribution:string;resource_url:string};
export default function BuklodOrganizationDiscipleship({scopeId}: {scopeId:string}) {
 const {user}=useAuth();
 return <OrganizationCatalog key={scopeId+':'+(user?.id??'')} scopeId={scopeId}/>;
}
function OrganizationCatalog({scopeId}: {scopeId:string}) {
 const {theme}=useBuklodTheme();
 const {user}=useAuth();
 const [enabled,setEnabled]=useState(false),[canManage,setCanManage]=useState(false),[loading,setLoading]=useState(true);
 const [canVerify,setCanVerify]=useState(false),[verificationStatus,setVerificationStatus]=useState<string|null>(null),[proof,setProof]=useState('');
 const [rows,setRows]=useState<Entry[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [title,setTitle]=useState(''),[description,setDescription]=useState(''),[source,setSource]=useState(''),[url,setUrl]=useState('');
 const [category,setCategory]=useState<'CHURCH_CURRICULUM'|'MINISTRY_RESOURCE'>('CHURCH_CURRICULUM');
 const [rights,setRights]=useState(false);
 const generation=useRef(0), writing=useRef(false);
 const reload=useCallback(async()=>{
  const n=++generation.current;
  setLoading(true);setError('');setEnabled(false);setCanManage(false);setCanVerify(false);setVerificationStatus(null);setRows([]);
  if(!user?.id){setLoading(false);return;}
  try {
   const p=await (supabase as any).rpc('buklod_open_discipleship_permissions_v1',{p_org:scopeId});
   if(n!==generation.current)return;
   if(p.error)throw p.error;
   setCanVerify(p.data?.can_verify===true);setVerificationStatus(p.data?.verification_status??null);
   if(!p.data?.enabled)return;
   setEnabled(true);setCanManage(p.data.can_manage===true);
   const q=await (supabase as any).from('buklod_open_discipleship_resources').select('id,title,description,category,source_attribution,resource_url').eq('organization_id',scopeId).order('created_at',{ascending:false}).limit(100);
   if(n!==generation.current)return;
   if(q.error)throw q.error;
   setRows(q.data??[]);
  }catch{if(n===generation.current)setError('Curriculum catalog is temporarily unavailable.');}
  finally{if(n===generation.current)setLoading(false);}
 },[scopeId,user?.id]);
 useEffect(()=>{void reload();return()=>{generation.current++;};},[reload]);
 const save=async()=>{
  if(!enabled||!canManage||!user?.id||writing.current)return;
  if(!title.trim()||!source.trim()||!/^https:\/\/[^\s]+$/.test(url.trim())||!rights){setError('Enter a title, attribution, HTTPS link and confirm permission.');return;}
  writing.current=true;setBusy(true);setError('');
  const n=generation.current;
  try {
   const q=await (supabase as any).from('buklod_open_discipleship_resources').insert({organization_id:scopeId,title:title.trim(),description:description.trim(),source_attribution:source.trim(),resource_url:url.trim(),category,rights_confirmed:true,created_by:user.id});
   if(n!==generation.current)return;
   if(q.error)throw q.error;
   setTitle('');setDescription('');setSource('');setUrl('');setRights(false);await reload();
  }catch{if(n===generation.current)setError('Could not save. Verify permission and connection before retrying.');}
  finally{writing.current=false;setBusy(false);}
 };
 if(!enabled&&!loading&&!canVerify)return error?<Text style={{color:theme.textSecondary}}>{error}</Text>:null;
 if(loading)return <ActivityIndicator color={theme.accent}/>;
 const textColor={color:theme.textPrimary}, muted={color:theme.textSecondary};
 const inputStyle=[styles.input,textColor,{borderColor:theme.border}];
 const submitIdentity=async()=>{
  if(writing.current||proof.trim().length<8)return;
  writing.current=true;setBusy(true);setError('');const n=generation.current;
  try{const q=await (supabase as any).rpc('buklod_submit_church_org_identity_v1',{p_org:scopeId,p_proof:proof.trim()});if(n!==generation.current)return;if(q.error)throw q.error;setProof('');await reload();}catch{if(n===generation.current)setError('Could not submit verification evidence.');}finally{writing.current=false;setBusy(false);}
 };
 if(!enabled)return <View style={[styles.card,{borderColor:theme.border,backgroundColor:theme.surface}]}><Text style={[styles.title,textColor]}>Church identity verification</Text><Text style={muted}>Verify your Church Organization once. Curriculum access activates automatically after identity verification, without a separate approval.</Text><Text style={muted}>Status: {verificationStatus??'NOT SUBMITTED'}</Text>{error?<Text style={muted}>{error}</Text>:null}{verificationStatus!=='SUBMITTED'&&<><TextInput accessibilityLabel="Church identity evidence" placeholder="Public church website or document reference" placeholderTextColor={theme.textMuted} value={proof} onChangeText={setProof} maxLength={500} editable={!busy} style={inputStyle}/><Text style={muted}>Do not include passwords, identity numbers or private documents here.</Text><Pressable accessibilityRole="button" disabled={busy||proof.trim().length<8} onPress={()=>void submitIdentity()} style={styles.action}><Text style={{color:theme.accent}}>Submit for identity verification</Text></Pressable></>}<Pressable accessibilityRole="button" onPress={()=>void reload()} style={styles.action}><Text style={{color:theme.accent}}>Refresh status</Text></Pressable></View>;
 return <View style={[styles.card,{borderColor:theme.border,backgroundColor:theme.surface}]}>
  <Text style={[styles.title,textColor]}>Organization Discipleship</Text>
  <Text style={muted}>{OPEN_DISCIPLESHIP.localNotice}</Text>
  {error?<Text accessibilityRole="alert" style={muted}>{error}</Text>:null}
  {rows.map(row=><Pressable key={row.id} accessibilityRole="link" onPress={()=>{if(/^https:\/\/[^\s]+$/.test(row.resource_url))void Linking.openURL(row.resource_url).catch(()=>setError('Could not open this resource.'));}} style={[styles.item,{borderColor:theme.border}]}>
   <Text style={[styles.title,textColor]}>{row.title}</Text><Text style={muted}>{discipleshipResourceLabel(row.category)} · {row.source_attribution}</Text>
   {row.description?<Text style={muted}>{row.description}</Text>:null}
  </Pressable>)}
  {!rows.length?<Text style={muted}>No organization materials yet.</Text>:null}
  {canManage&&<View style={{gap:8}}>
   <Text style={[styles.title,textColor]}>Add organization material</Text>
   {(['CHURCH_CURRICULUM','MINISTRY_RESOURCE'] as const).map(v=><Pressable key={v} accessibilityRole="radio" accessibilityState={{selected:category===v}} disabled={busy} onPress={()=>setCategory(v)} style={styles.action}><Text style={textColor}>{category===v?'●':'○'} {discipleshipResourceLabel(v)}</Text></Pressable>)}
   <TextInput accessibilityLabel="Material title" placeholder="Title" placeholderTextColor={theme.textMuted} value={title} onChangeText={setTitle} maxLength={200} editable={!busy} style={inputStyle}/>
   <TextInput accessibilityLabel="Description" placeholder="Description" placeholderTextColor={theme.textMuted} value={description} onChangeText={setDescription} maxLength={5000} multiline editable={!busy} style={inputStyle}/>
   <TextInput accessibilityLabel="Source attribution" placeholder="Church, ministry or rights holder" placeholderTextColor={theme.textMuted} value={source} onChangeText={setSource} maxLength={200} editable={!busy} style={inputStyle}/>
   <TextInput accessibilityLabel="HTTPS resource link" placeholder="https://" placeholderTextColor={theme.textMuted} value={url} onChangeText={setUrl} maxLength={2000} autoCapitalize="none" editable={!busy} style={inputStyle}/>
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:rights}} disabled={busy} onPress={()=>setRights(v=>!v)} style={styles.action}><Text style={textColor}>{rights?'☑':'☐'} I have permission to share this material.</Text></Pressable>
   <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void save()} style={styles.action}><Text style={{color:theme.accent,fontWeight:'800'}}>{busy?'Saving…':'Save material'}</Text></Pressable>
  </View>}
  <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void reload()} style={styles.action}><Text style={{color:theme.accent}}>Refresh</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({card:{padding:14,borderWidth:1,borderRadius:12,gap:10},title:{fontSize:16,fontWeight:'800'},input:{borderWidth:1,borderRadius:8,padding:10,minHeight:44},item:{paddingVertical:12,borderBottomWidth:1,gap:5},action:{minHeight:44,justifyContent:'center'}});

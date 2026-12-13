import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,Text,TextInput,View} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {useFocusEffect} from 'expo-router';
import {supabase} from '@/lib/supabase';
type Status={id:string|null;revision:string|null;status:string;reason:string|null;case_id:string|null;name:string;commitment_ok:boolean};
const allowed=['application/pdf','image/jpeg','image/png','image/webp'];
const green='#185D38';
const inputStyle={backgroundColor:'#fff',color:'#173B2F',borderColor:'#CFE4D2',borderWidth:1,borderRadius:8,padding:10} as const;
function Action({label,disabled,onPress}:{label:string;disabled:boolean;onPress:()=>void}){
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,backgroundColor:green,borderRadius:8,opacity:disabled?0.5:1}}><Text style={{color:'#fff',fontWeight:'700',textAlign:'center'}}>{label}</Text></Pressable>;
}
export default function BuklodMentoringExemptionCard({scopeId}:{scopeId:string}){
 const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [role,setRole]=useState(''),[ministry,setMinistry]=useState(''),[location,setLocation]=useState(''),[years,setYears]=useState(''),[purpose,setPurpose]=useState(''),[consent,setConsent]=useState(false);
 const [file,setFile]=useState<DocumentPicker.DocumentPickerAsset|null>(null);
 const seq=useRef(0),locked=useRef(false);
 const pending=useRef<{id:string;revision:string;path:string;uploaded:boolean}|null>(null);
 const clear=useCallback(()=>{seq.current++;setStatus(null);setFile(null);setConsent(false);setRole('');setMinistry('');setLocation('');setYears('');setPurpose('');setError('');pending.current=null;},[]);
 const load=useCallback(async()=>{
  const n=++seq.current;if(!scopeId)return;
  try{
   const {data:{user}}=await supabase.auth.getUser();if(!user)return;
   const {data,error}=await (supabase as any).rpc('buklod_my_mentoring_exemption_v1',{p_scope_id:scopeId});
   const {data:{user:current}}=await supabase.auth.getUser();
   if(n!==seq.current||current?.id!==user.id)return;
   if(error?.code==='PGRST202'||error?.code==='42883'||error?.code==='42501'){setStatus(null);return;}
   if(error||typeof data?.status!=='string')throw Error('Exemption service unavailable.');
   setStatus(data);setError('');
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Unable to load application.');}
 },[scopeId]);
 useEffect(()=>{clear();const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'){clear();}});return()=>{seq.current++;subscription.unsubscribe();};},[scopeId,clear]);
 useFocusEffect(useCallback(()=>{void load();return()=>{seq.current++;};},[load]));
 const change=(setter:(s:string)=>void)=>(s:string)=>{pending.current=null;setter(s);};
 const choose=async()=>{
  try{
   const result=await DocumentPicker.getDocumentAsync({type:allowed,multiple:false,copyToCacheDirectory:true});
   if(result.canceled)return;
   const a=result.assets[0];if(!a||!allowed.includes(a.mimeType||'')||(a.size!=null&&a.size>5242880))throw Error('Choose one PDF or image, up to 5 MB.');
   pending.current=null;setFile(a);setError('');
  }catch(e){setError(e instanceof Error?e.message:'Unable to select proof.');}
 };
 const review=async(id:string,revision:string)=>{await supabase.functions.invoke('buklod-mentoring-exemption-review',{body:{id,revision}});};
 const submit=async()=>{
  if(locked.current||!consent||!file||!scopeId)return;
  const n=seq.current;locked.current=true;setBusy(true);setError('');
  try{
   const {data:{user},error:authError}=await supabase.auth.getUser();if(authError||!user||n!==seq.current)throw Error('Sign in again.');
   let p=pending.current;
   if(!p){
    const {data,error}=await (supabase as any).rpc('buklod_prepare_mentoring_exemption_v1',{p_scope_id:scopeId,p_role:role,p_ministry:ministry,p_location:location,p_years:Number(years),p_purpose:purpose,p_mime:file.mimeType,p_consent:true});
    if(error||!data?.id||!data?.revision||!data?.proof_path||n!==seq.current)throw Error(error?.message||'Application not prepared.');
    p={id:data.id,revision:data.revision,path:data.proof_path,uploaded:false};pending.current=p;
   }
   if(!p.uploaded){
    const response=await fetch(file.uri);const bytes=await response.arrayBuffer();
    if(!bytes.byteLength||bytes.byteLength>5242880)throw Error('Proof must be between 1 byte and 5 MB.');
    const {data:{user:current}}=await supabase.auth.getUser();if(current?.id!==user.id||n!==seq.current)throw Error('Account changed.');
    const {error}=await supabase.storage.from('buklod-mentoring-exemption-proof').upload(p.path,bytes,{contentType:file.mimeType,upsert:false});
    // Duplicate response after interrupted upload is checked by the submit RPC against exact path and MIME.
    if(error&&!/already exists|duplicate/i.test(error.message||''))throw Error(error.message);
    p.uploaded=true;
   }
   const {data,error}=await (supabase as any).rpc('buklod_submit_mentoring_exemption_v1',{p_id:p.id,p_revision:p.revision});
   if(error||!data?.status||n!==seq.current)throw Error(error?.message||'Submission not confirmed.');
   setFile(null);setConsent(false);pending.current=null;
   if(data.status==='submitted')await review(p.id,p.revision);
   if(n===seq.current)await load();
  }catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Application not confirmed. Retry.');}
  finally{locked.current=false;setBusy(false);}
 };
 const resume=async()=>{
  if(locked.current||!status?.id||!status.revision)return;
  const n=seq.current;locked.current=true;setBusy(true);
  try{await review(status.id,status.revision);if(n===seq.current)await load();}
  finally{locked.current=false;setBusy(false);}
 };
 if(!status&&!error)return null;
 const editable=status?.commitment_ok&&['none','draft','needs_information','declined','revoked'].includes(status.status);
 const valid=!!file&&consent&&role.trim().length>=2&&ministry.trim().length>=2&&location.trim().length>=2&&/^\d{1,3}$/.test(years)&&Number(years)<=100&&purpose.trim().length>=15;
 return <View style={{padding:12,borderWidth:1,borderColor:'#CFE4D2',backgroundColor:'#EDF7EF',borderRadius:14,gap:8}}>
 <Text style={{fontWeight:'900',fontSize:16,color:green}}>Founding Mentor Exemption</Text>
 <Text style={{color:'#294F38'}}>Para sa qualified Pastor, Missionary o Bible Teacher na walang mentor. Exemption sa mentoring prerequisite lamang; kailangan pa rin ang Cluster membership, commitment at official assessment.</Text>
 {error?<Text accessibilityRole="alert" style={{color:'#9A302B'}}>{error}</Text>:null}
 {status&&<><Text style={{fontWeight:'700',color:green}}>Status: {status.status==='none'?'Not yet applied':status.status.replaceAll('_',' ')}</Text>
 {status.reason?<Text style={{color:'#294F38'}}>{status.reason}</Text>:null}
 {!status.commitment_ok?<Text style={{color:'#294F38'}}>Accept the Discipleship Commitment first.</Text>:null}
 {status.status==='approved'?<Text style={{color:green}}>Exemption approved. This does not certify ordination or award points; independent lesson access requires the coordinated assessment gate.</Text>:null}
 {['submitted','screening'].includes(status.status)&&<Action label="Check or resume AI review" disabled={busy} onPress={()=>void resume()}/>}
 </>}
 {editable&&<>
 <Text style={{color:green,fontWeight:'700'}}>Registered name: {status?.name}</Text>
 <TextInput style={inputStyle} placeholder="Ministry role" value={role} onChangeText={change(setRole)} maxLength={120} editable={!busy}/>
 <TextInput style={inputStyle} placeholder="Church / ministry" value={ministry} onChangeText={change(setMinistry)} maxLength={200} editable={!busy}/>
 <TextInput style={inputStyle} placeholder="City / municipality" value={location} onChangeText={change(setLocation)} maxLength={200} editable={!busy}/>
 <TextInput style={inputStyle} placeholder="Years in ministry" keyboardType="number-pad" value={years} onChangeText={change(setYears)} maxLength={3} editable={!busy}/>
 <TextInput style={inputStyle} placeholder="Reason for exemption (15+ characters)" value={purpose} onChangeText={change(setPurpose)} multiline maxLength={1500} editable={!busy}/>
 <Text style={{color:'#294F38'}}>One proof only: ministerial ID, ordination/appointment, church certification or equivalent. No separate signed recommendation. Redact unrelated sensitive information before upload.</Text>
 <Action label={file?'Replace proof: '+file.name:'Choose PDF or image (max 5 MB)'} disabled={busy} onPress={()=>void choose()}/>
 <Pressable disabled={busy} accessibilityRole="checkbox" accessibilityState={{checked:consent}} onPress={()=>setConsent(v=>!v)}><Text style={{color:green}}>{consent?'☑':'☐'} I confirm my information is correct and consent to private processing of this ministry document, including AI review via the approved Gemini service and authorized support review if needed. This is never public.</Text></Pressable>
 <Action label="Submit exemption request" disabled={busy||!valid} onPress={()=>void submit()}/>
 </>}
 {busy?<ActivityIndicator color={green}/>:null}
 <Action label="Refresh application" disabled={busy} onPress={()=>void load()}/>
 </View>;
}

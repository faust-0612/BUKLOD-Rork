import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Linking,Pressable,Text,TextInput,View} from 'react-native';
import {supabase} from '@/lib/supabase';
type Review={id:string;revision:string;case_id:string;applicant_name:string;ministry_role:string;ministry_name:string;ministry_location:string;years:number;purpose:string;status:string;decision_reason:string|null};
const green='#185D38';
function Button({label,disabled,onPress}:{label:string;disabled:boolean;onPress:()=>void}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,borderRadius:8,backgroundColor:green,opacity:disabled?0.5:1}}><Text style={{color:'#fff',fontWeight:'700'}}>{label}</Text></Pressable>;}
export default function BuklodMentoringExemptionReviewCard({systemAdmin=false}:{systemAdmin?:boolean}){
 const [rows,setRows]=useState<Review[]>([]),[selected,setSelected]=useState<Review|null>(null),[reason,setReason]=useState(''),[reviewer,setReviewer]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const seq=useRef(0),lock=useRef(false);
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'){seq.current++;setRows([]);setSelected(null);setReason('');setReviewer('');setNotice('');setError('');}});return()=>{seq.current++;subscription.unsubscribe();};},[]);
 const run=async(fn:(n:number)=>Promise<void>)=>{if(lock.current)return;const n=++seq.current;lock.current=true;setBusy(true);setError('');setNotice('');try{await fn(n);}catch(e){if(n===seq.current)setError(e instanceof Error?e.message:'Operation unavailable.');}finally{lock.current=false;setBusy(false);}};
 const load=()=>void run(async n=>{
  setRows([]);setSelected(null);setReason('');
  const {data,error}=await (supabase as any).rpc('buklod_list_mentoring_exemption_reviews_v1',{p_limit:100});
  if(n!==seq.current)return;if(error||!Array.isArray(data))throw Error(error?.code==='42501'?'Exemption reviewer permission required.':'Exemption queue unavailable.');setRows(data);
 });
 const proof=()=>void run(async n=>{
  if(!selected)return;
  const {data,error}=await supabase.functions.invoke('buklod-mentoring-exemption-review',{body:{action:'staff_document',id:selected.id,revision:selected.revision}});
  if(n!==seq.current)return;if(error||typeof data?.signed_url!=='string'||!data.signed_url.startsWith('https://'))throw Error('Authorized document unavailable.');
  await Linking.openURL(data.signed_url);
 });
 const decide=(decision:string)=>void run(async n=>{
  if(!selected||reason.trim().length<10)return;
  const {data,error}=await (supabase as any).rpc('buklod_review_mentoring_exemption_v1',{p_id:selected.id,p_revision:selected.revision,p_decision:decision,p_reason:reason.trim()});
  if(n!==seq.current)return;if(error||data?.status!==decision)throw Error(error?.message||'Decision not confirmed.');
  setRows(p=>p.map(r=>r.id===selected.id?{...r,status:decision,decision_reason:reason.trim()}:r));setSelected(null);setReason('');setNotice('Decision recorded.');
 });
 const delegate=(enabled:boolean)=>void run(async n=>{
  const {error}=await (supabase as any).rpc('buklod_admin_set_exemption_reviewer_v1',{p_user_id:reviewer.trim(),p_enabled:enabled});
  if(n!==seq.current)return;if(error)throw Error(error.message);setNotice(enabled?'Reviewer delegation recorded; existing BSOC permission and case assignment still required.':'Reviewer delegation revoked.');
 });
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 return <View style={{padding:12,borderWidth:1,borderColor:'#CFE4D2',backgroundColor:'#EDF7EF',borderRadius:12,gap:8}}>
 <Text style={{fontWeight:'900',color:green,fontSize:16}}>Mentoring Exemption Reviews</Text>
 <Text style={{color:'#294F38'}}>Private review queue. Delegated staff require an assigned BSOC case and current permission.</Text>
 <Button label="Load exemption applications" disabled={busy} onPress={load}/>
 {busy?<ActivityIndicator color={green}/>:null}
 {error?<Text accessibilityRole="alert" style={{color:'#9A302B'}}>{error}</Text>:null}
 {notice?<Text style={{color:green}}>{notice}</Text>:null}
 {rows.map(r=><Pressable key={r.id} disabled={busy} onPress={()=>{setSelected(r);setReason('');}}><Text style={{padding:5,color:green,fontWeight:'700'}}>{r.applicant_name} · {r.status.replaceAll('_',' ')}</Text></Pressable>)}
 {selected&&<View style={{backgroundColor:'#fff',padding:10,borderRadius:8,gap:8}}>
 <Text style={{color:green,fontWeight:'800'}}>{selected.applicant_name} · {selected.ministry_role}</Text>
 <Text style={{color:'#294F38'}}>{selected.ministry_name} · {selected.ministry_location} · {selected.years} years</Text>
 <Text style={{color:'#294F38'}}>{selected.purpose}</Text>
 <Text style={{color:'#294F38'}}>Status: {selected.status} {selected.decision_reason||''}</Text>
 <Button label="Open private proof (60-second link)" disabled={busy} onPress={proof}/>
 <TextInput value={reason} onChangeText={setReason} editable={!busy} placeholder="Decision reason (10+ characters)" multiline maxLength={500} style={{borderWidth:1,borderColor:'#CFE4D2',padding:8,color:green}}/>
 {['submitted','screening','staff_review','needs_information'].includes(selected.status)&&<>
 <Button label="Approve exemption" disabled={busy||reason.trim().length<10} onPress={()=>decide('approved')}/>
 <Button label="Request clearer proof" disabled={busy||reason.trim().length<10} onPress={()=>decide('needs_information')}/>
 <Button label="Decline with reason" disabled={busy||reason.trim().length<10} onPress={()=>decide('declined')}/>
 </>}
 {systemAdmin&&selected.status==='approved'&&<Button label="Revoke exemption prospectively" disabled={busy||reason.trim().length<10} onPress={()=>decide('revoked')}/>}
 </View>}
 {systemAdmin&&<>
 <Text style={{color:green,fontWeight:'700'}}>Delegate qualified BSOC reviewer (existing member UUID)</Text>
 <TextInput value={reviewer} onChangeText={setReviewer} editable={!busy} autoCapitalize="none" placeholder="Reviewer account UUID" style={{borderWidth:1,borderColor:'#CFE4D2',padding:8,color:green}}/>
 <Button label="Grant reviewer authority" disabled={busy||!uuid.test(reviewer.trim())} onPress={()=>delegate(true)}/>
 <Button label="Revoke reviewer authority" disabled={busy||!uuid.test(reviewer.trim())} onPress={()=>delegate(false)}/>
 </>}
 </View>;
}

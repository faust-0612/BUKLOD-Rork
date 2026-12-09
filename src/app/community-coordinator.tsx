import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Platform,Pressable,ScrollView,Share,Text,TextInput,View} from 'react-native';
import {Redirect,router,useFocusEffect} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as QRCode from 'qrcode';
import {File,Paths} from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {VOLUNTEER_ROLES,parseVolunteerCode} from '@/lib/communityCoordinatorVolunteer';
import {supabase} from '@/lib/supabase';
import {useNetwork} from '@/providers/NetworkProvider';
import {useAuth} from '@/providers/AuthProvider';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import {COORDINATOR_RELEASE_ENABLED,CAMPAIGN_KINDS,MARKETING_MATERIALS,buildCoordinatorShareMessage,buildCoordinatorInviteUrl,buildCoordinatorPoster,canPlanCampaign,coordinatorDraftKey,parseCoordinatorDraft,bindCoordinatorDraft,type CoordinatorOfflineDraft} from '@/lib/communityCoordinatorMarketing';
import {COORDINATOR_ORIENTATION,normalizeCoordinatorCredential} from '@/lib/communityCoordinatorOrientation';
import {BuklodQrMatrix} from '@/components/BuklodQrMatrix';
import {loadMyBuklodReferralReconciliationV1} from '@/lib/buklodReferralV2';
import {useBuklodScope} from '@/providers/BuklodScopeProvider';

type TermReview={id:string;appointment_id:string;kind:string;status:string;reason:string;response?:string;decision_note?:string;territory:string;created_at:string};
type Item={id:string;territory?:string;status?:string;category?:string;statement?:string;message?:string;decision_note?:string;resolution?:string;applicant?:string;owner_id?:string;expires_at?:string};
type Campaign={id:string;kind:string;title:string;plan:string;status?:string;outcome?:string;review_note?:string;territory?:string;scheduled_at?:string;venue?:string;partnership_stage?:string};
type LeadershipPortfolio={id:string;campaign_id:string;campaign_title:string;status:string;version:number;score?:number;review_note?:string;outreach:string;consent:string;reflection:string;holder?:string};
type ServiceRequest={id:string;kind:string;period_start?:string;campaign_id?:string;evidence_ref?:string;description:string;proposed_bp:number;status:string;review_note?:string;holder?:string};
type ServiceAward={holder:string;kind:string;source_id:string|null;label:string;points:number};
type ServiceReceipt={kind:string;points:number;state:string;claim_state:string;created_at:string};
type Assistance={id:string;category:string;requested_centavos:number;approved_centavos?:number;status:string;review_note?:string;justification?:string;settlement_ref?:string};
type Milestone={id:string;campaign_id:string;campaign_title:string;title:string;deliverable:string;due_date:string;status:string;version:number;outcome?:string;review_note?:string};
type Campaigns={mine:Campaign[];review:Campaign[]};
type MarketingDashboard={coverage:{geo_level:string;total_scopes:number;active_seats:number}[];campaigns:{status:string;count:number}[]};
type Hub={admin:boolean;applications:Item[];appointments:Item[];cases:Item[];review_applications:Item[];review_cases:Item[]};
const categories=['WELFARE','PROTECTION','LEAVE','SUPPORT','APPEAL','RESIGNATION'];
type StoredDraft = {key:string; draft:CoordinatorOfflineDraft};
const draftWrites = new Set<string>();

export default function CoordinatorScreen(){
 const {session,loading}=useAuth(); const {theme}=useBuklodTheme();
 if(loading&&!session)return <ActivityIndicator color={theme.accent}/>;
 if(!session)return <Redirect href="/(auth)/login"/>;
 if(!COORDINATOR_RELEASE_ENABLED)return <View style={{flex:1,padding:24,justifyContent:'center',gap:16,backgroundColor:theme.canvas}}><Text style={{color:theme.textPrimary,fontSize:18}}>Community Coordinator is not yet available.</Text><Text style={{color:theme.textMuted}}>This feature requires a verified service rollout. No application or reward request has been submitted.</Text><Pressable accessibilityRole="button" onPress={()=>router.replace('/buklod' as any)}><Text style={{color:theme.accent}}>Return to Community Wall</Text></Pressable></View>;
 return <CoordinatorHub key={session.user.id} owner={session.user.id}/>;
}
function CoordinatorHub({owner}:{owner:string}){
 const {theme}=useBuklodTheme();const insets=useSafeAreaInsets();const {scopes}=useBuklodScope();
 const [hub,setHub]=useState<Hub|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[territory,setTerritory]=useState(''),[statement,setStatement]=useState(''),[appointment,setAppointment]=useState(''),[category,setCategory]=useState('SUPPORT'),[message,setMessage]=useState(''),[note,setNote]=useState('');
 const [payoutQueue,setPayoutQueue]=useState<{holder:string;credit_count:number;amount_centavos:number}[]>([]),[payoutBatch,setPayoutBatch]=useState<{batch_id:string;holder:string;credit_ids:string[];amount_centavos:number}|null>(null),[paymentRef,setPaymentRef]=useState('');
 const [funding,setFunding]=useState<{recorded_centavos:number;paid_centavos:number;reserved_centavos:number;available_centavos:number}|null>(null),[fundAmount,setFundAmount]=useState(''),[fundRef,setFundRef]=useState(''),[cancelReason,setCancelReason]=useState(''),[statusReason,setStatusReason]=useState('');
 const [dashboard,setDashboard]=useState<MarketingDashboard|null>(null),[payments,setPayments]=useState<{id:string;amount_centavos:number;external_ref:string;recorded_at:string}[]>([]);
 const payoutKey=useRef('');
 const [territorialBalance,setTerritorialBalance]=useState<{accrued_centavos:number;reserved_centavos:number;paid_centavos:number;under_review_centavos:number}|null>(null);
 const {online}=useNetwork();
 const [drafts,setDrafts]=useState<StoredDraft[]>([]);
 const [selectedKey,setSelectedKey]=useState(''),[editing,setEditing]=useState(false);
 const selected=drafts.find(row=>row.key===selectedKey);
 const offlineDraft=selected?.draft;
 const [offlineReady,setOfflineReady]=useState(false),[storageError,setStorageError]=useState('');
 const [offlineKind,setOfflineKind]=useState<string>('PROMOTION'),[offlineTitle,setOfflineTitle]=useState(''),[offlinePlan,setOfflinePlan]=useState(''),[offlineAppointment,setOfflineAppointment]=useState('');
 const [campaigns,setCampaigns]=useState<Campaigns|null>(null),[kind,setKind]=useState<string>('PROMOTION'),[title,setTitle]=useState(''),[plan,setPlan]=useState(''),[outcomes,setOutcomes]=useState<Record<string,string>>({}),[campaignNote,setCampaignNote]=useState('');
 const [inviteUrl,setInviteUrl]=useState(''),[welfare,setWelfare]=useState<{enabled:boolean;due_days:number}|null>(null);
 const [credential,setCredential]=useState<{appointment:string;code:string}|null>(null),[verifyCode,setVerifyCode]=useState(''),[verified,setVerified]=useState<{valid:boolean;display_name?:string;territory?:string;geo_level?:string;expires_at?:string;appointed_at?:string}|null>(null);
 const [orientation,setOrientation]=useState<{eligible:boolean;completed:boolean}|null>(null),[answers,setAnswers]=useState<Record<number,number>>({}),[orientationFeedback,setOrientationFeedback]=useState('');
 const [career,setCareer]=useState<{rank:string|null;verified_campaigns:number;history:{rank:string;reason:string;created_at:string}[]}|null>(null),[careerQueue,setCareerQueue]=useState<{holder:string;territory:string;rank:string;verified_campaigns:number}[]>([]),[promotionReasons,setPromotionReasons]=useState<Record<string,string>>({});
 const promotionKeys=useRef<Record<string,string>>({});
 const [termHub,setTermHub]=useState<{mine:TermReview[];review:TermReview[]}|null>(null),[termReason,setTermReason]=useState(''),[termTarget,setTermTarget]=useState(''),[termNotes,setTermNotes]=useState<Record<string,string>>({});
 const termKey=useRef('');
 const [regional,setRegional]=useState<{unmapped_provinces:number;provinces:{id:string;name:string;region_code?:string;region_name?:string;source_ref?:string;version?:number;approved:boolean}[];regions:{region_code:string;region_name:string;geo_level:string;total_scopes:number;active_seats:number}[]}|null>(null),[regionProvince,setRegionProvince]=useState(''),[regionCode,setRegionCode]=useState(''),[regionName,setRegionName]=useState(''),[regionSource,setRegionSource]=useState('');
 const [leadershipCode,setLeadershipCode]=useState(''),[leadershipInput,setLeadershipInput]=useState(''),[leadershipVerification,setLeadershipVerification]=useState<{valid:boolean;display_name?:string;curriculum_version?:string;issued_at?:string}|null>(null);
 const [officeThreads,setOfficeThreads]=useState<{appointment_id:string;territory:string;title:string;status:string;unread:number}[]>([]);
 type OfficeMessage={id:string;sender_role:string;body:string;created_at:string;mine:boolean};
 const [officeThread,setOfficeThread]=useState(''),[officeMessages,setOfficeMessages]=useState<OfficeMessage[]>([]),[officeMessageDraft,setOfficeMessageDraft]=useState('');
 const officeMessageKey=useRef(''),officeThreadGeneration=useRef(0),selectedOfficeThread=useRef('');
 // A full page leaves its first row's predecessor unknown. Keep that cursor
 // even if a later head page is separated from loaded history by a gap.
 const officePredecessors=useRef(new Set<string>());
 const officeVisible=useRef(false),officePending=useRef<number|null>(null);
 const [officeRefreshDelayed,setOfficeRefreshDelayed]=useState(false);
 const [office,setOffice]=useState<{id:string;title:string;body:string;territory:string;read:boolean;read_count:number|null}[]>([]),[bulletinTitle,setBulletinTitle]=useState(''),[bulletinBody,setBulletinBody]=useState(''),[bulletinScope,setBulletinScope]=useState('');
 const bulletinRequest=useRef<{id:string;expiry:string}|null>(null);
 const [appointmentRecord,setAppointmentRecord]=useState<{appointment_id:string;name:string;territory:string;geo_level:string;appointed_at:string;expires_at:string;status:string}|null>(null);
 const [protection,setProtection]=useState<{mine:{id:string;category:string;message:string;status:string;resolution?:string;assigned:boolean}[];assigned:{id:string;category:string;message:string}[];queue:{id:string;category:string;reviewer?:string}[];reviewers:{user_id:string;enabled:boolean}[]}|null>(null),[reviewerId,setReviewerId]=useState(''),[protectionNotes,setProtectionNotes]=useState<Record<string,string>>({}),[rightsAccepted,setRightsAccepted]=useState(false);
 const [volunteerHub,setVolunteerHub]=useState<{joined:{campaign_id:string;title:string;role:string;territory:string;scheduled_at?:string;venue?:string;campaign_status:string}[];teams:{campaign_id:string;title:string;status:string;volunteers:number}[]}|null>(null),[volunteerCode,setVolunteerCode]=useState(''),[volunteerPreview,setVolunteerPreview]=useState<{available:boolean;title?:string;territory?:string;scheduled_at?:string;venue?:string}|null>(null),[volunteerRole,setVolunteerRole]=useState<string>('WELCOME'),[volunteerConsent,setVolunteerConsent]=useState(false),[teamInvite,setTeamInvite]=useState<{campaign:string;code:string}|null>(null);
 const [enrollmentHealth,setEnrollmentHealth]=useState<{territorial_enabled:boolean;referral_enabled:boolean;pending:number;review:number;credited:number;excluded:number}|null>(null);
 const [milestones,setMilestones]=useState<{mine:Milestone[];review:Milestone[]}|null>(null),[milestoneCampaign,setMilestoneCampaign]=useState(''),[milestoneTitle,setMilestoneTitle]=useState(''),[milestoneDeliverable,setMilestoneDeliverable]=useState(''),[milestoneDue,setMilestoneDue]=useState(''),[milestoneNotes,setMilestoneNotes]=useState<Record<string,string>>({});
 const milestoneKey=useRef('');
 const [development,setDevelopment]=useState<{month:string;plans:{month:string;goals:string;reflection?:string}[]}|null>(null),[devGoals,setDevGoals]=useState(''),[devReflection,setDevReflection]=useState('');
 const [assistance,setAssistance]=useState<{mine:Assistance[];queue:Assistance[];funding:{id:string;funding_ref:string;amount_centavos:number}[];available_centavos:number|null}|null>(null);
 const [aidCategory,setAidCategory]=useState('TRANSPORT'),[aidAmount,setAidAmount]=useState(''),[aidReason,setAidReason]=useState(''),[aidAppointment,setAidAppointment]=useState('');
 const [welfareFundAmount,setWelfareFundAmount]=useState(''),[welfareFundRef,setWelfareFundRef]=useState(''),[aidNotes,setAidNotes]=useState<Record<string,string>>({}),[aidRefs,setAidRefs]=useState<Record<string,string>>({});
 const aidKey=useRef('');
 const [serviceEvidence,setServiceEvidence]=useState<{reward_activation:boolean;orientation_completed:boolean;proposed_orientation_bp:number;verified_activities:{id:string;title:string;proposed_bp:number}[]}|null>(null);
 const [serviceReview,setServiceReview]=useState<{enabled:boolean;exceptional_enabled:boolean;mine:ServiceRequest[];review:ServiceRequest[];awardable:ServiceAward[];awards:{ledger_id:string;holder:string;kind:string;points:number;state:string;claim_state:string}[]}|null>(null);
 const [serviceReceipts,setServiceReceipts]=useState<ServiceReceipt[]>([]),[serviceKind,setServiceKind]=useState('WEEKLY_REPORT'),[servicePeriod,setServicePeriod]=useState(''),[serviceCampaign,setServiceCampaign]=useState(''),[serviceRef,setServiceRef]=useState(''),[serviceDescription,setServiceDescription]=useState(''),[serviceNotes,setServiceNotes]=useState<Record<string,string>>({});
 const serviceKey=useRef('');
 const [portfolioHub,setPortfolioHub]=useState<{academy_credit_enabled:boolean;mine:LeadershipPortfolio[];review:LeadershipPortfolio[]}|null>(null);
 const [portfolioCampaign,setPortfolioCampaign]=useState(''),[portfolioOutreach,setPortfolioOutreach]=useState(''),[portfolioConsent,setPortfolioConsent]=useState(''),[portfolioReflection,setPortfolioReflection]=useState(''),[portfolioRevision,setPortfolioRevision]=useState<LeadershipPortfolio|null>(null);
 const [portfolioGrades,setPortfolioGrades]=useState<Record<string,{outreach:string;consent:string;planning:string;note:string}>>({});
 const portfolioKey=useRef('');
 const [scheduleDrafts,setScheduleDrafts]=useState<Record<string,{date:string;venue:string}>>({});
 const campaignKey=useRef('');
 const active=useRef(true),locked=useRef(false),appKey=useRef(''),caseKey=useRef('');
 const loadGeneration=useRef(0);
 async function requireCurrentOwner(){const {data,error:e}=await supabase.auth.getSession();if(e||data.session?.user.id!==owner||!active.current)throw Error('Original account required');}
 function clearOfficeThread(){selectedOfficeThread.current='';++officeThreadGeneration.current;officeMessageKey.current='';setOfficeThread('');setOfficeMessages([]);officePredecessors.current.clear();setOfficeMessageDraft('');setOfficeRefreshDelayed(false);}
 async function load(){const generation=++loadGeneration.current;try{await requireCurrentOwner();if(generation!==loadGeneration.current)return;const [{data,error:e},marketing,balance,marketingDashboard,myPayments,welfareStatus,orientationStatus,careerStatus,officeStatus,protectionStatus,rightsStatus,volunteerStatus,milestoneStatus,developmentStatus,assistanceStatus,serviceStatus,serviceReviewStatus,serviceReceiptStatus,portfolioStatus,officeThreadStatus,termStatus]=await Promise.all([supabase.rpc('buklod_ccs_home_v1'),supabase.rpc('buklod_ccs_campaigns_v1'),supabase.rpc('buklod_ccs_territorial_balance_v1'),supabase.rpc('buklod_ccs_marketing_dashboard_v1'),supabase.rpc('buklod_ccs_my_payments_v1'),supabase.rpc('buklod_ccs_welfare_status_v1'),supabase.rpc('buklod_ccs_orientation_status_v1'),supabase.rpc('buklod_ccs_career_v1'),supabase.rpc('buklod_ccs_office_v1'),supabase.rpc('buklod_ccs_protection_hub_v1'),supabase.rpc('buklod_ccs_rights_status_v1'),supabase.rpc('buklod_ccs_volunteer_hub_v1'),supabase.rpc('buklod_ccs_milestones_v1'),supabase.rpc('buklod_ccs_development_v1'),supabase.rpc('buklod_ccs_assistance_hub_v1'),supabase.rpc('buklod_ccs_service_evidence_v1'),supabase.rpc('buklod_ccs_service_review_hub_v1'),supabase.rpc('buklod_ccs_my_service_bp_v1'),supabase.rpc('buklod_ccs_portfolio_hub_v1'),supabase.rpc('buklod_ccs_office_threads_v1'),supabase.rpc('buklod_ccs_term_hub_v1')]);await requireCurrentOwner();if(!active.current||generation!==loadGeneration.current)return;if(e||!data)throw e??Error('Coordinator service unavailable');setHub(data as Hub);if((data as Hub).admin){const [queue,funds,rankQueue,enrollment,regionStatus]=await Promise.all([supabase.rpc('buklod_ccs_admin_payout_queue_v1'),supabase.rpc('buklod_ccs_admin_funding_summary_v1'),supabase.rpc('buklod_ccs_admin_career_queue_v1'),supabase.rpc('buklod_ccs_admin_enrollment_health_v1'),supabase.rpc('buklod_ccs_region_dashboard_v1')]);await requireCurrentOwner();if(!active.current||generation!==loadGeneration.current)return;setPayoutQueue(queue.error?[]:queue.data??[]);setFunding(funds.error?null:funds.data);setCareerQueue(rankQueue.error?[]:rankQueue.data??[]);setEnrollmentHealth(enrollment.error?null:enrollment.data);setRegional(regionStatus.error?null:regionStatus.data);}else{setPayoutQueue([]);setPayoutBatch(null);setFunding(null);setCareerQueue([]);setEnrollmentHealth(null);setRegional(null);}setTerritorialBalance(balance.error?null:balance.data);setDashboard(marketingDashboard.error?null:marketingDashboard.data);setPayments(myPayments.error?[]:myPayments.data??[]);setWelfare(welfareStatus.error?null:welfareStatus.data);setOrientation(orientationStatus.error?null:orientationStatus.data);setCareer(careerStatus.error?null:careerStatus.data);setOffice(officeStatus.error?[]:officeStatus.data??[]);setProtection(protectionStatus.error?null:protectionStatus.data);setRightsAccepted(!rightsStatus.error&&rightsStatus.data===true);setVolunteerHub(volunteerStatus.error?null:volunteerStatus.data);setMilestones(milestoneStatus.error?null:milestoneStatus.data);setDevelopment(developmentStatus.error?null:developmentStatus.data);setAssistance(assistanceStatus.error?null:assistanceStatus.data);setServiceEvidence(serviceStatus.error?null:serviceStatus.data);setServiceReview(serviceReviewStatus.error?null:serviceReviewStatus.data);setServiceReceipts(serviceReceiptStatus.error?[]:serviceReceiptStatus.data?.receipts??[]);setPortfolioHub(portfolioStatus.error?null:portfolioStatus.data);const confirmedThreads=officeThreadStatus.error?[]:officeThreadStatus.data??[];setOfficeThreads(confirmedThreads);if(selectedOfficeThread.current&&!confirmedThreads.some((t:{appointment_id:string})=>t.appointment_id===selectedOfficeThread.current))clearOfficeThread();setTermHub(termStatus.error?null:termStatus.data);setCredential(old=>old&&(data as Hub).appointments.some(x=>x.id===old.appointment&&canPlanCampaign(x.status))?old:null);if(!(data as Hub).appointments.some(x=>canPlanCampaign(x.status)))setInviteUrl('');setCampaigns(marketing.error?null:marketing.data as Campaigns);setError('');}catch{if(active.current&&generation===loadGeneration.current){setHub(null);setDashboard(null);setPayments([]);setFunding(null);setTerritorialBalance(null);setCampaigns(null);setOfficeThreads([]);clearOfficeThread();setError('Coordinator service unavailable. Retry when connected.');}}}
 useEffect(()=>{active.current=true;return()=>{active.current=false;++loadGeneration.current;};},[]);
 useEffect(()=>{if(online)void load();else ++loadGeneration.current;},[online]);
 const [storageAttempt,setStorageAttempt]=useState(0);
 useEffect(()=>{
  let current=true;
  async function openDrafts(){
   const legacy=coordinatorDraftKey(owner);
   const keys=(await AsyncStorage.getAllKeys()).filter(key=>key===legacy||key.startsWith(legacy+'/'));
   const entries=keys.length?await AsyncStorage.multiGet(keys):[];
   const rows:StoredDraft[]=[];
   let invalid=false;
   for(const [key,raw] of entries){
    if(raw===null)continue;
    const draft=parseCoordinatorDraft(raw,owner);
    if(!draft||(key!==legacy&&key!==legacy+'/'+draft.id)){invalid=true;continue;}
    rows.push({key,draft});
   }
   if(current){setDrafts(rows);setOfflineReady(true);setStorageError(invalid?'An unreadable draft was kept on this device. Other drafts are available.':'');}
  }
  void openDrafts().catch(()=>{if(current)setStorageError('Saved drafts could not be opened. Your stored data was retained.');});
  return ()=>{current=false;};
 },[owner,storageAttempt]);
 function selectDraft(row?:StoredDraft){
  setSelectedKey(row?.key??'');setEditing(false);setOfflineAppointment('');
  setOfflineTitle(row?.draft.title??'');setOfflinePlan(row?.draft.plan??'');setOfflineKind(row?.draft.kind??'PROMOTION');
 }
 function remember(row:StoredDraft){
  if(!active.current)return;
  setDrafts(old=>[...old.filter(item=>item.key!==row.key),row]);selectDraft(row);
 }
 async function changeDraft(key:string,action:()=>Promise<void>,failure:string){
  if(locked.current||draftWrites.has(key)||!offlineReady)return;
  locked.current=true;draftWrites.add(key);setBusy(true);setError('');
  async function writeCurrent(){
   const raw=await AsyncStorage.getItem(key);
   const saved=parseCoordinatorDraft(raw,owner);
   if(!active.current)return;
   if(selected ? !saved||JSON.stringify(saved)!==JSON.stringify(selected.draft) : raw!==null){
    selectDraft();setOfflineReady(false);setStorageAttempt(n=>n+1);
    throw Error('Draft changed');
   }
   await action();
  }
  try{
   if(Platform.OS==='web'){
    if(!globalThis.navigator?.locks)throw Error('Browser storage lock unavailable');
    await globalThis.navigator.locks.request(key,writeCurrent);
   }else await writeCurrent();
  }catch{if(active.current)setError(failure);}
  finally{draftWrites.delete(key);locked.current=false;if(active.current)setBusy(false);}
 }
 async function saveOfflineDraft(){
  if(offlineDraft?.appointment)return;
  const id=offlineDraft?.id??Crypto.randomUUID();
  const key=selected?.key??coordinatorDraftKey(owner)+'/'+id;
  await changeDraft(key,async()=>{
   const draft=parseCoordinatorDraft(JSON.stringify({version:1,owner,id,kind:offlineKind,title:offlineTitle,plan:offlinePlan,appointment:null}),owner);
   if(!draft)throw Error('Invalid draft');
   await AsyncStorage.setItem(key,JSON.stringify(draft));remember({key,draft});
  },'Draft could not be saved. Check the selected draft and try again.');
 }
 async function syncOfflineDraft(){
  if(!online||!selected||!offlineDraft)return;
  const {key}=selected;
  await changeDraft(key,async()=>{
   await requireCurrentOwner();
   const target=offlineDraft.appointment??offlineAppointment;
   if(!hub?.appointments.some(a=>a.id===target&&canPlanCampaign(a.status)))throw Error('Active appointment required');
   const bound=bindCoordinatorDraft(offlineDraft,owner,target);
   await AsyncStorage.setItem(key,JSON.stringify(bound));if(!active.current)return;
   remember({key,draft:bound});
   const {data:latest,error:sessionError}=await supabase.auth.getSession();if(sessionError||latest.session?.user.id!==owner||!active.current)throw Error('Original account required');
   const result=await supabase.rpc('buklod_ccs_campaign_create_v1',{p_id:bound.id,p_appointment:bound.appointment,p_kind:bound.kind,p_title:bound.title,p_plan:bound.plan});
   if(result.error)throw result.error;
   await AsyncStorage.removeItem(key);
   if(active.current){setDrafts(old=>old.filter(row=>row.key!==key));selectDraft();void load();}
  },'Draft retained. Refresh your active appointment and retry with the original account; the same campaign request will be reused.');
 }
 async function discardOfflineDraft(){
  if(!selected||selected.draft.appointment)return;
  const {key}=selected;
  await changeDraft(key,async()=>{
   await AsyncStorage.removeItem(key);
   if(active.current){setDrafts(old=>old.filter(row=>row.key!==key));selectDraft();}
  },'Draft could not be cleared.');
 }
 async function loadOfficeThread(target:string,before?:OfficeMessage,refresh=false){
  if(!target||target!==selectedOfficeThread.current||!officeVisible.current)return;
  if(refresh&&officePending.current!==null)return;
  const gen=++officeThreadGeneration.current;
  officePending.current=gen;
  const current=()=>active.current&&officeVisible.current&&gen===officeThreadGeneration.current&&selectedOfficeThread.current===target;
  try{
   await requireCurrentOwner();if(!current())return;
   const result=await supabase.rpc('buklod_ccs_office_messages_v1',{p_appointment:target,p_before:before?.created_at??null,p_before_id:before?.id??null});await requireCurrentOwner();if(!current())return;
   if(result.error){
    // Keep only the already authorized, in-memory view on a transient
    // refresh failure. Denial, a changed account or an unknown error still
    // clears the conversation and draft.
    if(refresh&&result.error.code!=='42501'&&[0,408,429,502,503,504].includes(result.status)){
     setOfficeRefreshDelayed(true);return;
    }
    throw result.error;
   }
   setOfficeRefreshDelayed(false);
   const messages:OfficeMessage[]=result.data??[];
   if(before)officePredecessors.current.add(before.id);
   for(const [index,message] of messages.entries()){
    if(index>0||messages.length<50)officePredecessors.current.add(message.id);
   }
   setOfficeMessages(old=>{
    const rows=new Map(old.map(m=>[m.id,m]));
    for(const m of messages)rows.set(m.id,m);
    return [...rows.values()].sort((a,b)=>a.created_at<b.created_at?-1:a.created_at>b.created_at?1:a.id.localeCompare(b.id));
   });
   if(refresh)return;
   const ids=messages.filter(m=>!m.mine).map(m=>m.id);
   if(ids.length){
    await requireCurrentOwner();if(!current())return;
    const read=await supabase.rpc('buklod_ccs_office_messages_read_v1',{p_appointment:target,p_ids:ids});
    if(!read.error&&current())void load();
   }
  }catch{if(current()){clearOfficeThread();setError('Office conversation unavailable. Retry when connected.');}}
  finally{if(officePending.current===gen)officePending.current=null;}
 }
 useFocusEffect(useCallback(()=>{
  if(!online)return;
  let timer:ReturnType<typeof setInterval>|undefined;
  function stop(){
   officeVisible.current=false;
   ++officeThreadGeneration.current;
   officePending.current=null;
   clearInterval(timer);
  }
  function update(){
   const visible=AppState.currentState==='active'&&(typeof document==='undefined'||!document.hidden);
   if(!visible){stop();return;}
   if(officeVisible.current)return;
   officeVisible.current=true;
   const refresh=()=>void loadOfficeThread(selectedOfficeThread.current,undefined,true);
   refresh();
   timer=setInterval(refresh,30000);
  }
  update();
  const sub=AppState.addEventListener('change',update);
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',update);
  return ()=>{stop();sub.remove();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',update);};
 },[online,owner]));

 async function submit(name:string,args:Record<string,unknown>,done:()=>void){
  if(locked.current)return;locked.current=true;setBusy(true);setError('');
  try{await requireCurrentOwner();const {error:e}=await supabase.rpc(name,args);if(e)throw e;await requireCurrentOwner();if(!active.current)return;done();await load();}
  catch{if(active.current)setError('Request not confirmed. Refresh to check its status, or retry the same request.');}
  finally{locked.current=false;if(active.current)setBusy(false);}
 }
 async function queryAction(name:string,args:Record<string,unknown>,done:(data:any)=>void){
  if(locked.current)return;locked.current=true;setBusy(true);setError('');
  try{await requireCurrentOwner();const result=await supabase.rpc(name,args);if(result.error)throw result.error;await requireCurrentOwner();if(active.current)done(result.data);}
  catch{if(active.current)setError('Request unavailable. Please retry online.');}
  finally{locked.current=false;if(active.current)setBusy(false);}
 }
 async function exportPoster(){
  if(locked.current)return;locked.current=true;setBusy(true);setError('');
  let file:File|null=null;
  try{const referral=await loadMyBuklodReferralReconciliationV1();const url=buildCoordinatorInviteUrl(referral.referral_code);if(!url)throw Error('Invalid invite');
   const qr=QRCode.create(url,{errorCorrectionLevel:'M'});const svg=buildCoordinatorPoster(referral.referral_code,qr.modules);
   if(!svg||!active.current)throw Error('Poster unavailable');
   if(Platform.OS==='web'){
    const href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
    try{const a=document.createElement('a');a.href=href;a.download='BUKLOD-invitation.svg';a.click();}finally{URL.revokeObjectURL(href);}
   }else{if(!await Sharing.isAvailableAsync())throw Error('Sharing unavailable');file=new File(Paths.cache,'BUKLOD-invitation-'+Crypto.randomUUID()+'.svg');file.create();file.write(svg);await Sharing.shareAsync(file.uri,{mimeType:'image/svg+xml',dialogTitle:'Share BUKLOD invitation poster'});}
  }catch{if(active.current)setError('Poster export unavailable. You may share the invitation text or QR instead.');}
  finally{try{if(file?.exists)file.delete();}catch{}locked.current=false;if(active.current)setBusy(false);}
 }
 const txt=(s:string)=> <Text style={{color:theme.textPrimary,fontSize:16}}>{s}</Text>;
 const heading=(s:string)=><Text style={{color:theme.textPrimary,fontSize:20,fontWeight:'700',marginTop:12}}>{s}</Text>;
 const button=(label:string,fn:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={busy||disabled} onPress={fn} style={{padding:12,borderWidth:1,borderColor:theme.accent,borderRadius:8,opacity:(busy||disabled)?0.5:1}}>{txt(label)}</Pressable>;
 const field=(value:string,change:(s:string)=>void,placeholder:string,maxLength=2000)=><TextInput editable={!busy} value={value} onChangeText={change} placeholder={placeholder} placeholderTextColor={theme.textMuted} multiline maxLength={maxLength} style={{minHeight:64,color:theme.textPrimary,borderWidth:1,borderColor:theme.textMuted,padding:10,borderRadius:8}}/>;
 const local=scopes.filter(s=>s.scope_type==='LOCAL'&&['BARANGAY','MUNICIPALITY_CITY','PROVINCE','REGION'].includes(s.geo_level??'')&&(!s.membership_status||s.membership_status==='ACTIVE'));
 return <ScrollView style={{flex:1,backgroundColor:theme.canvas}} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,paddingTop:Math.max(16,insets.top),paddingBottom:insets.bottom+24,gap:10}}>
 {button('Back',()=>router.canGoBack()?router.back():router.replace('/hub' as any))}
 {heading('BUKLOD Coordinator Hub')}{txt('Promote. Connect. Grow. • BUKLOD appointment only, not a government credential.')}
 {button('Refresh',()=>void load())}{busy&&<ActivityIndicator color={theme.accent}/>}
 {!!error&&<Text accessibilityRole="alert" style={{color:theme.textPrimary}}>{error}</Text>}
 {heading('Offline marketing drafts')}
 {txt('Save public-facing campaign plans on this device, even without a connection. Do not enter names, contacts, private cases, financial data or other confidential information. Local storage is not a secure vault. Publishing requires an active appointment and connection.')}
 {!offlineReady?<>{txt(storageError||'Opening saved drafts…')}{!!storageError&&button('Retry opening drafts',()=>setStorageAttempt(n=>n+1))}</>:<>
 {!!storageError&&txt(storageError)}
 {drafts.map(row=><View key={row.key}>{button('Open '+row.draft.title,()=>selectDraft(row))}</View>)}
 {selected&&button('New campaign draft',()=>selectDraft())}
 {offlineDraft&&!editing?<>{txt(offlineDraft.kind+' • '+offlineDraft.title)}{txt(offlineDraft.plan)}
 {hub?.appointments.filter(a=>canPlanCampaign(a.status)&&(!offlineDraft.appointment||a.id===offlineDraft.appointment)).map(a=><View key={'offline-'+a.id}>{button((offlineAppointment===a.id||offlineDraft.appointment===a.id?'Selected: ':'')+(a.territory??'Appointment'),()=>setOfflineAppointment(a.id))}</View>)}
 {button('Sync saved campaign',()=>void syncOfflineDraft(),!online||!hub?.appointments.some(a=>a.id===(offlineDraft.appointment??offlineAppointment)&&canPlanCampaign(a.status)))}
 {!offlineDraft.appointment&&button('Edit saved draft',()=>setEditing(true))}
 {!offlineDraft.appointment?button('Discard unsent draft',()=>void discardOfflineDraft()):txt('A sync was attempted. Retry the same request to avoid duplicate campaigns; the pending draft cannot be overwritten.')}
 </>:<>{CAMPAIGN_KINDS.map(k=><View key={'offline-'+k}>{button((offlineKind===k?'Selected: ':'')+k,()=>setOfflineKind(k))}</View>)}{field(offlineTitle,setOfflineTitle,'Public campaign title',120)}{field(offlinePlan,setOfflinePlan,'Non-confidential marketing plan')}{button('Save on this device',()=>void saveOfflineDraft(),offlineTitle.trim().length<5||offlinePlan.trim().length<10)}</>}</>}

 {hub&&<>
 {heading('Promotion & Marketing')}{txt('Our main mission: introduce BUKLOD, welcome new members, form partnerships and grow local communities. No member surveillance, unsolicited mass messaging or guaranteed earnings.')}
 {hub.appointments.some(x=>canPlanCampaign(x.status))&&<>
 {heading('Share approved introduction messages')}
 {MARKETING_MATERIALS.map(m=><View key={m.id}>{button(m.label,()=>{if(locked.current)return;locked.current=true;setBusy(true);void (async()=>{try{const referral=await loadMyBuklodReferralReconciliationV1();if(!active.current)return;const text=buildCoordinatorShareMessage(m.id,referral.referral_code);if(!text)throw Error('Invalid invite');await Share.share({message:text});}catch{if(active.current)setError('Invite unavailable. Please retry.');}finally{locked.current=false;if(active.current)setBusy(false);}})();})}</View>)}
 {button('Export print-ready invitation poster (SVG)',()=>void exportPoster())}
 {button('Show my invitation QR',()=>{if(locked.current)return;locked.current=true;setBusy(true);void (async()=>{try{const referral=await loadMyBuklodReferralReconciliationV1();const url=buildCoordinatorInviteUrl(referral.referral_code);if(!url)throw Error('Invalid code');if(active.current)setInviteUrl(url);}catch{if(active.current)setError('Invitation QR unavailable.');}finally{locked.current=false;if(active.current)setBusy(false);}})();})}
 {!!inviteUrl&&<View style={{alignItems:'center',gap:8}}><BuklodQrMatrix value={inviteUrl}/>{txt(inviteUrl)}{button('Hide invitation QR',()=>setInviteUrl(''))}</View>}
 {txt('Sharing uses your existing referral code. No separate coordinator payout or campaign conversion is implied.')}
 </>}
 {regional&&hub.admin&&<>{heading('Regional coverage validation')}{txt('Aggregate coverage only. Use an authoritative current geography reference; independent approval required. This does not create regional membership or appointment authority. Unmapped provinces: '+regional.unmapped_provinces)}
 {regional.regions.map(x=><View key={x.region_code+x.geo_level}>{txt(x.region_name+' • '+x.geo_level+' • '+x.active_seats+'/'+x.total_scopes+' active seats')}</View>)}
 {regional.provinces.map(p=><View key={p.id}>{button((regionProvince===p.id?'Selected: ':'')+p.name+(p.approved?' • approved':p.version?' • review pending':' • unmapped'),()=>{setRegionProvince(p.id);setRegionCode(p.region_code??'');setRegionName(p.region_name??'');setRegionSource(p.source_ref??'');})}{!p.approved&&p.version!=null&&button('Independently approve '+p.region_name,()=>void submit('buklod_ccs_region_approve_v1',{p_province:p.id,p_version:p.version},()=>{}))}</View>)}
 {field(regionCode,setRegionCode,'Official region code',10)}{field(regionName,setRegionName,'Official region name',120)}{field(regionSource,setRegionSource,'Official source/version reference',240)}
 {button('Submit region mapping for review',()=>void submit('buklod_ccs_region_submit_v1',{p_province:regionProvince,p_code:regionCode,p_name:regionName,p_source:regionSource},()=>{}),!regionProvince||!/^\d{2,10}$/.test(regionCode)||regionName.trim().length<2||regionSource.trim().length<10)}</>}
 {dashboard&&<>{heading('Local marketing overview')}{dashboard.coverage.map(x=><View key={x.geo_level}>{txt(x.geo_level+': '+x.active_seats+' / '+x.total_scopes+' active coordinator seats')}</View>)}{dashboard.campaigns.map(x=><View key={x.status}>{txt(x.status+' campaigns: '+x.count)}</View>)}</>}
 {campaigns===null?txt('Campaign service unavailable. Refresh to retry.'):null}
 {campaigns&&hub.appointments.some(x=>canPlanCampaign(x.status))&&<>
 {heading('Plan a local campaign')}{txt('Select an active appointment under My appointments below.')}
 {CAMPAIGN_KINDS.map(k=><View key={k}>{button((k===kind?'Selected: ':'')+k,()=>{setKind(k);campaignKey.current='';})}</View>)}
 {field(title,s=>{setTitle(s);campaignKey.current='';},'Campaign title',120)}
 {field(plan,s=>{setPlan(s);campaignKey.current='';},'Plan, audience and intended activity. No private contact lists.')}
 {button('Create campaign',()=>{campaignKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_campaign_create_v1',{p_id:campaignKey.current,p_appointment:appointment,p_kind:kind,p_title:title,p_plan:plan},()=>{setTitle('');setPlan('');campaignKey.current='';});},!canPlanCampaign(hub.appointments.find(x=>x.id===appointment)?.status)||title.trim().length<5||plan.trim().length<10)}
 </>}
 {campaigns&&<>{heading('Marketing calendar')}{campaigns.mine.filter(x=>x.scheduled_at&&['PLANNED','RETURNED'].includes(x.status??'')).sort((a,b)=>(a.scheduled_at??'').localeCompare(b.scheduled_at??'')).map(x=><View key={'calendar-'+x.id}>{txt(x.title+' • '+new Date(x.scheduled_at!).toLocaleString()+' • '+(x.venue??''))}</View>)}{heading('My campaigns')}{campaigns.mine.map(x=><View key={x.id} style={{gap:6}}>{txt(x.title+' — '+x.status)}{!!x.review_note&&txt(x.review_note)}
 {['PLANNED','RETURNED'].includes(x.status??'')&&<>{field(scheduleDrafts[x.id]?.date??'',
 s=>setScheduleDrafts(old=>({...old,[x.id]:{date:s,venue:old[x.id]?.venue??''}})),'Schedule (YYYY-MM-DDTHH:mm, local time)',32)}
 {field(scheduleDrafts[x.id]?.venue??'',s=>setScheduleDrafts(old=>({...old,[x.id]:{date:old[x.id]?.date??'',venue:s}})),'Public venue (optional)',160)}
 {button('Save campaign schedule',()=>{const d=scheduleDrafts[x.id];const at=new Date(d?.date??'');if(!Number.isFinite(at.getTime()))return;void submit('buklod_ccs_campaign_schedule_v1',{p_id:x.id,p_at:at.toISOString(),p_venue:d?.venue??''},()=>{});},!Number.isFinite(new Date(scheduleDrafts[x.id]?.date??'').getTime()))}
 {x.kind==='PARTNERSHIP'&&<>{txt('Partnership stage: '+(x.partnership_stage??'Not set'))}{['PROSPECT','CONTACTED','DISCUSSION','AGREED','CLOSED'].map(stage=><View key={stage}>{button(stage,()=>void submit('buklod_ccs_partnership_stage_v1',{p_id:x.id,p_stage:stage},()=>{}))}</View>)}</>}
 {field(outcomes[x.id]??'',s=>setOutcomes(old=>({...old,[x.id]:s})),'Aggregate outcome, no personal information')}{button('Submit campaign outcome',()=>void submit('buklod_ccs_campaign_submit_v1',{p_id:x.id,p_outcome:outcomes[x.id]},()=>setOutcomes(old=>({...old,[x.id]:''}))), (outcomes[x.id]??'').trim().length<10)}</>}
 </View>)}
 {hub.admin&&<>{heading('Review submitted campaigns')}{field(campaignNote,setCampaignNote,'Required review note')}
 {campaigns.review.map(x=><View key={x.id} style={{gap:6}}>{txt(x.title+' • '+x.territory)}{txt(x.plan)}{txt(x.outcome??'')}
 {button('Verify outcome',()=>void submit('buklod_ccs_campaign_review_v1',{p_id:x.id,p_accept:true,p_note:campaignNote},()=>setCampaignNote('')),campaignNote.trim().length<5)}
 {button('Return for improvement',()=>void submit('buklod_ccs_campaign_review_v1',{p_id:x.id,p_accept:false,p_note:campaignNote},()=>setCampaignNote('')),campaignNote.trim().length<5)}
 </View>)}</>}
 </>}
 {volunteerHub&&<>{heading('Volunteer opportunities')}
 {txt('Join an outreach campaign voluntarily. Adult active accounts only. No payment promise, contact-list collection, or compulsory participation. Leave whenever you wish.')}
 {field(volunteerCode,s=>{setVolunteerCode(s);setVolunteerPreview(null);setVolunteerConsent(false);},'Paste BUKLOD-VOLUNTEER invitation code',64)}
 {button('Preview volunteer opportunity',()=>{const code=parseVolunteerCode(volunteerCode);if(code){setVolunteerPreview(null);void queryAction('buklod_ccs_volunteer_preview_v1',{p_code:code},setVolunteerPreview);}},!parseVolunteerCode(volunteerCode))}
 {volunteerPreview&&<>{txt(volunteerPreview.available?(volunteerPreview.title??'')+' • '+(volunteerPreview.territory??''):'Invitation unavailable.')}
 {volunteerPreview.available&&<>{!!volunteerPreview.scheduled_at&&txt(new Date(volunteerPreview.scheduled_at).toLocaleString()+' • '+(volunteerPreview.venue??''))}
 {VOLUNTEER_ROLES.map(role=><View key={role}>{button((role===volunteerRole?'Selected: ':'')+role,()=>setVolunteerRole(role))}</View>)}
 {button(volunteerConsent?'Consent confirmed (tap to undo)':'I voluntarily agree to join this campaign',()=>setVolunteerConsent(!volunteerConsent))}
 {button('Join volunteer campaign',()=>void submit('buklod_ccs_volunteer_join_v1',{p_code:parseVolunteerCode(volunteerCode),p_role:volunteerRole,p_consent:volunteerConsent},()=>{setVolunteerCode('');setVolunteerPreview(null);setVolunteerConsent(false);}),!volunteerConsent)}</>}</>}
 {volunteerHub.joined.map(v=><View key={v.campaign_id} style={{gap:6}}>{txt(v.title+' • '+v.role+' • '+v.campaign_status)}{!!v.scheduled_at&&txt(new Date(v.scheduled_at).toLocaleString()+' • '+(v.venue??''))}{button('Leave volunteer campaign',()=>void submit('buklod_ccs_volunteer_leave_v1',{p_campaign:v.campaign_id},()=>{}))}</View>)}
 {volunteerHub.teams.map(t=><View key={t.campaign_id} style={{gap:6}}>{txt(t.title+' • '+t.volunteers+' opted-in volunteers')}{['PLANNED','RETURNED'].includes(t.status)&&button('Create / show volunteer invitation',()=>void queryAction('buklod_ccs_volunteer_invite_v1',{p_campaign:t.campaign_id,p_enabled:true},data=>{const code=parseVolunteerCode(String(data??''));if(code)setTeamInvite({campaign:t.campaign_id,code});}))}{button('Disable volunteer invitation',()=>void submit('buklod_ccs_volunteer_invite_v1',{p_campaign:t.campaign_id,p_enabled:false},()=>setTeamInvite(null)))}</View>)}
 {teamInvite&&<View style={{alignItems:'center',gap:6}}><BuklodQrMatrix value={'BUKLOD-VOLUNTEER:'+teamInvite.code}/>{txt('BUKLOD-VOLUNTEER:'+teamInvite.code)}{button('Share volunteer invitation',()=>void Share.share({message:'Open BUKLOD Coordinator Hub and preview this voluntary outreach opportunity: BUKLOD-VOLUNTEER:'+teamInvite.code}))}{button('Hide volunteer code',()=>setTeamInvite(null))}</View>}
 </>}
 {milestones&&<>{heading('Campaign action milestones')}
 {txt('Plan outreach deliverables and request verification. No member activity monitoring or penalty for overdue tasks.')}
 {campaigns?.mine.filter(c=>['PLANNED','RETURNED'].includes(c.status??'')).map(c=><View key={'milestone-'+c.id}>{button((milestoneCampaign===c.id?'Selected: ':'')+c.title,()=>{setMilestoneCampaign(c.id);milestoneKey.current='';})}</View>)}
 {hub.appointments.some(x=>canPlanCampaign(x.status))&&<>{field(milestoneTitle,s=>{setMilestoneTitle(s);milestoneKey.current='';},'Milestone title',160)}{field(milestoneDeliverable,s=>{setMilestoneDeliverable(s);milestoneKey.current='';},'Expected outreach deliverable')}{field(milestoneDue,s=>{setMilestoneDue(s);milestoneKey.current='';},'Due date YYYY-MM-DD',10)}
 {button('Add campaign milestone',()=>{milestoneKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_milestone_create_v1',{p_id:milestoneKey.current,p_campaign:milestoneCampaign,p_title:milestoneTitle,p_deliverable:milestoneDeliverable,p_due:milestoneDue},()=>{setMilestoneTitle('');setMilestoneDeliverable('');setMilestoneDue('');milestoneKey.current='';});},!milestoneCampaign||milestoneTitle.trim().length<5||milestoneDeliverable.trim().length<10||!/^\d{4}-\d{2}-\d{2}$/.test(milestoneDue))}</>}
 {[...milestones.mine,...milestones.review].map(m=>{const review=milestones.review.some(x=>x.id===m.id);return <View key={m.id} style={{gap:6}}>{txt(m.campaign_title+' • '+m.title+' • '+m.status)}{txt('Due '+m.due_date+' — '+m.deliverable)}{!!m.outcome&&txt(m.outcome)}{!!m.review_note&&txt(m.review_note)}
 {(review||['OPEN','RETURNED'].includes(m.status))&&<>{field(milestoneNotes[m.id]??'',s=>setMilestoneNotes(old=>({...old,[m.id]:s})),review?'Review evidence and reason':'Outcome or cancellation reason')}{(review?['VERIFY','RETURN']:['SUBMIT','CANCEL']).map(action=><View key={action}>{button(action,()=>void submit('buklod_ccs_milestone_transition_v1',{p_id:m.id,p_version:m.version,p_action:action,p_note:milestoneNotes[m.id]},()=>setMilestoneNotes(old=>({...old,[m.id]:''}))), (milestoneNotes[m.id]??'').trim().length<10)}</View>)}</>}</View>})}
 </>}
 {development&&hub.appointments.some(x=>['ACTIVE','LEAVE'].includes(x.status??''))&&<>{heading('Monthly development plan')}{txt('Private goals and optional personal reflection. Not visible to other users or admin through this feature; no effect on pay or rank.')}
 {development.plans.map(p=><View key={p.month}>{txt(p.month+' — '+p.goals)}{!!p.reflection&&txt(p.reflection)}{p.month===development.month&&button('Edit current plan',()=>{setDevGoals(p.goals);setDevReflection(p.reflection??'');})}</View>)}
 {field(devGoals,setDevGoals,'This month’s marketing and personal development goals')}{field(devReflection,setDevReflection,'Optional private reflection')}
 {button('Save plan for '+development.month.slice(0,7),()=>void submit('buklod_ccs_development_save_v1',{p_month:development.month,p_goals:devGoals,p_reflection:devReflection},()=>{setDevGoals('');setDevReflection('');}),devGoals.trim().length<10)}</>}
 {heading('Apply to serve')}{local.length===0&&txt('No eligible local membership found. Set up your location first.')}
 {local.map(s=><View key={s.scope_id}>{button((territory===s.scope_id?'Selected: ':'')+s.name,()=>{setTerritory(s.scope_id);appKey.current='';})}</View>)}
 {field(statement,s=>{setStatement(s);appKey.current='';},'Why do you want to serve?')}
 {button('Submit application',()=>{appKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_apply_v1',{p_id:appKey.current,p_scope:territory,p_statement:statement},()=>{setStatement('');appKey.current='';});},!territory||statement.trim().length<10)}
 {hub.applications.map(x=><View key={x.id}>{txt((x.territory??'')+' — '+x.status)}{!!x.decision_note&&txt(x.decision_note)}{x.status==='PENDING'&&button('Withdraw application',()=>void submit('buklod_ccs_withdraw_application_v1',{p_id:x.id},()=>{}))}</View>)}
 {heading('My appointments')}{hub.appointments.length===0&&txt('No appointment yet.')}
 {hub.appointments.map(x=><View key={x.id}>{button((appointment===x.id?'Selected: ':'')+(x.territory??'')+' — '+x.status,()=>{setAppointment(x.id);caseKey.current='';campaignKey.current='';})}{txt('Term ends '+(x.expires_at??'').slice(0,10))}</View>)}
 {hub.appointments.some(x=>['ACTIVE','LEAVE'].includes(x.status??''))&&<>{field(statusReason,setStatusReason,'Reason for leave return or voluntary resignation',1000)}{hub.appointments.filter(x=>['ACTIVE','LEAVE'].includes(x.status??'')).map(x=><View key={'status-'+x.id} style={{gap:6}}>{x.status==='LEAVE'&&button('Return to service: '+x.territory,()=>void submit('buklod_ccs_self_status_v1',{p_id:x.id,p_action:'RETURN',p_reason:statusReason},()=>setStatusReason('')),statusReason.trim().length<5)}{button('Voluntarily resign: '+x.territory,()=>void submit('buklod_ccs_self_status_v1',{p_id:x.id,p_action:'RESIGN',p_reason:statusReason},()=>setStatusReason('')),statusReason.trim().length<5)}</View>)}</>}
 {termHub&&<>{heading('Appointment term and due process')}{txt('Renewal is voluntary and available within 90 days before expiration. Ordinary revocation requires seven days’ notice, the right to respond and an independent admin decision. Protected appeal remains available.')}
 {hub.appointments.filter(a=>['ACTIVE','LEAVE'].includes(a.status??'')).map(a=><View key={'term-'+a.id}>{button((termTarget===a.id?'Selected: ':'')+(a.territory??'Appointment'),()=>{setTermTarget(a.id);termKey.current='';})}</View>)}
 {hub.admin&&officeThreads.filter(a=>['ACTIVE','LEAVE'].includes(a.status)).map(a=><View key={'term-office-'+a.appointment_id}>{button((termTarget===a.appointment_id?'Selected: ':'')+a.title+' • '+a.territory,()=>{setTermTarget(a.appointment_id);termKey.current='';})}</View>)}
 {field(termReason,s=>{setTermReason(s);termKey.current='';},'Documented term renewal or ordinary review reason')}
 {button('Request voluntary renewal',()=>{termKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_term_request_v1',{p_id:termKey.current,p_appointment:termTarget,p_kind:'RENEW',p_reason:termReason},()=>{termKey.current='';setTermReason('');});},!hub.appointments.some(a=>a.id===termTarget)||termReason.trim().length<20)}
 {hub.admin&&button('Issue ordinary revocation notice',()=>{termKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_term_request_v1',{p_id:termKey.current,p_appointment:termTarget,p_kind:'REVOKE',p_reason:termReason},()=>{termKey.current='';setTermReason('');});},!officeThreads.some(a=>a.appointment_id===termTarget)||termReason.trim().length<20)}
 {termHub.mine.map(t=><View key={t.id} style={{gap:6}}>{txt(t.territory+' • '+t.kind+' • '+t.status)}{txt(t.reason)}{!!t.response&&txt(t.response)}{!!t.decision_note&&txt(t.decision_note)}
 {t.status==='PENDING'&&t.kind==='REVOKE'&&hub.appointments.some(a=>a.id===t.appointment_id)&&<>{field(termNotes[t.id]??'',s=>setTermNotes(old=>({...old,[t.id]:s})),'Your response to the notice')}{button('Submit response',()=>void submit('buklod_ccs_term_respond_v1',{p_id:t.id,p_response:termNotes[t.id]},()=>{}),(termNotes[t.id]??'').trim().length<10)}</>}
 {t.status==='PENDING'&&(t.kind==='RENEW'&&hub.appointments.some(a=>a.id===t.appointment_id)||t.kind==='REVOKE'&&hub.admin&&!hub.appointments.some(a=>a.id===t.appointment_id))&&button('Withdraw own request',()=>void submit('buklod_ccs_term_withdraw_v1',{p_id:t.id},()=>{}))}</View>)}
 {termHub.review.map(t=><View key={'review-'+t.id} style={{gap:6}}>{txt(t.territory+' • '+t.kind)}{txt(t.reason)}{!!t.response&&txt('Response: '+t.response)}{txt('Notice/request: '+new Date(t.created_at).toLocaleString())}
 {field(termNotes[t.id]??'',s=>setTermNotes(old=>({...old,[t.id]:s})),'Independent review findings')}
 {[true,false].map(accept=><View key={String(accept)}>{button(accept?'Approve term action':'Decline term action',()=>void submit('buklod_ccs_term_decide_v1',{p_id:t.id,p_accept:accept,p_note:termNotes[t.id]},()=>{}),(termNotes[t.id]??'').trim().length<20)}</View>)}</View>)}
 </>}
 {career?.rank&&<>{heading('Career development')}{txt('Recognition: '+career.rank+' • Verified campaigns: '+career.verified_campaigns)}{txt('Candidate → Accredited → Senior → Executive → Distinguished. Recognition does not change territorial authority or cash eligibility.')}{career.history.map(h=><View key={h.created_at+h.rank}>{txt(h.rank+' — '+h.reason)}</View>)}</>}
 {hub.admin&&<>{heading('Career recognition review')}{txt('Review service quality, training, ethical outreach and impact. Never promote solely for recruitment volume.')}
 {careerQueue.filter(q=>q.rank!=='DISTINGUISHED').map(q=>{const next=q.rank==='ACCREDITED'?'SENIOR':q.rank==='SENIOR'?'EXECUTIVE':'DISTINGUISHED';return <View key={q.holder} style={{gap:6}}>{txt(q.territory+' • '+q.rank+' • '+q.verified_campaigns+' verified campaigns')}{field(promotionReasons[q.holder]??'',s=>{setPromotionReasons(old=>({...old,[q.holder]:s}));delete promotionKeys.current[q.holder];},'Evidence of service quality and leadership')}
 {button('Approve '+next,()=>{promotionKeys.current[q.holder] ||= Crypto.randomUUID();void submit('buklod_ccs_admin_promote_v1',{p_id:promotionKeys.current[q.holder],p_holder:q.holder,p_rank:next,p_reason:promotionReasons[q.holder]},()=>{delete promotionKeys.current[q.holder];setPromotionReasons(old=>({...old,[q.holder]:''}));});},q.verified_campaigns<1||(promotionReasons[q.holder]??'').trim().length<20)}</View>})}</>}
  {heading('Coordinator Office')}{txt('Official bulletin board for appointed coordinators. This does not grant access to other members’ messages.')}
 {heading('Office conversations')}{txt('Operational marketing and support only. Use protected welfare/appeal workflow for confidential complaints.')}
 {officeThreads.map(t=><View key={t.appointment_id}>{button(t.title+' • '+t.territory+(t.unread?' • '+t.unread+' unread':''),()=>{selectedOfficeThread.current=t.appointment_id;setOfficeThread(t.appointment_id);setOfficeMessages([]);officePredecessors.current.clear();setOfficeMessageDraft('');setOfficeRefreshDelayed(false);officeMessageKey.current='';void loadOfficeThread(t.appointment_id);})}</View>)}
 {!!officeThread&&<>{button('Refresh conversation',()=>void loadOfficeThread(officeThread,undefined,true))}
 {officeRefreshDelayed&&txt('Conversation refresh delayed. Showing previously loaded messages.')}
 {officeMessages.map(m=><View key={m.id} style={{padding:10,borderColor:theme.textMuted,borderWidth:1,borderRadius:8}}>{!officePredecessors.current.has(m.id)&&button('Load older messages',()=>void loadOfficeThread(officeThread,m))}{txt(m.mine?'You':m.sender_role==='CENTRAL'?'Central office':'Coordinator')}{txt(m.body)}{txt(new Date(m.created_at).toLocaleString())}</View>)}
 {field(officeMessageDraft,s=>{setOfficeMessageDraft(s);officeMessageKey.current='';},'Operational office message')}
 {button('Send office message',()=>{officeMessageKey.current ||= Crypto.randomUUID();const target=officeThread;if(target!==selectedOfficeThread.current)return;void submit('buklod_ccs_office_message_send_v1',{p_id:officeMessageKey.current,p_appointment:target,p_body:officeMessageDraft},()=>{if(selectedOfficeThread.current===target){setOfficeMessageDraft('');officeMessageKey.current='';void loadOfficeThread(target,undefined,true);}});},officeMessageDraft.trim().length<2||!officeThreads.some(t=>t.appointment_id===officeThread&&['ACTIVE','LEAVE'].includes(t.status)))}</>}

 {office.map(b=><View key={b.id} style={{gap:6}}>{txt(b.title+' • '+b.territory)}{txt(b.body)}{hub.admin?txt('Read confirmations: '+(b.read_count??0)):b.read?txt('Read'):button('Mark as read',()=>void submit('buklod_ccs_office_read_v1',{p_id:b.id},()=>{}))}</View>)}
 {hub.admin&&<>{heading('Publish official bulletin')}{button((!bulletinScope?'Selected: ':'')+'All coordinators',()=>{setBulletinScope('');bulletinRequest.current=null;})}
 {local.map(s=><View key={'bulletin-'+s.scope_id}>{button((bulletinScope===s.scope_id?'Selected: ':'')+s.name,()=>{setBulletinScope(s.scope_id);bulletinRequest.current=null;})}</View>)}
 {field(bulletinTitle,s=>{setBulletinTitle(s);bulletinRequest.current=null;},'Bulletin title',120)}{field(bulletinBody,s=>{setBulletinBody(s);bulletinRequest.current=null;},'Official guidance, no personal details')}
 {button('Publish for 30 days',()=>{bulletinRequest.current ||= {id:Crypto.randomUUID(),expiry:new Date(Date.now()+30*86400000).toISOString()};void submit('buklod_ccs_office_publish_v1',{p_id:bulletinRequest.current.id,p_scope:bulletinScope||null,p_title:bulletinTitle,p_body:bulletinBody,p_expires:bulletinRequest.current.expiry},()=>{setBulletinTitle('');setBulletinBody('');bulletinRequest.current=null;});},bulletinTitle.trim().length<5||bulletinBody.trim().length<10)}</>}
 {button('Open my existing Action Tracker',()=>router.push({pathname:'/scope/action-tracker',params:{scopeId:'mine'}} as any))}
 {heading('Appointment record')}
 {hub.appointments.map(x=><View key={'record-'+x.id}>{button('View appointment record — '+x.territory,()=>void queryAction('buklod_ccs_appointment_record_v1',{p_id:x.id},setAppointmentRecord))}</View>)}
 {appointmentRecord&&<>{txt('BUKLOD Community Leadership Network')}{txt(appointmentRecord.name+' • '+appointmentRecord.geo_level+' • '+appointmentRecord.territory)}{txt('Appointment '+appointmentRecord.appointment_id)}{txt('Term: '+appointmentRecord.appointed_at.slice(0,10)+' to '+appointmentRecord.expires_at.slice(0,10)+' • '+appointmentRecord.status)}{txt('Internal appointment record. Not a signed letter or government ID. Online verification required.')}{button('Close appointment record',()=>setAppointmentRecord(null))}</>}
 {heading('Digital coordinator ID')}
 {txt('Optional sharing: the verification code reveals your profile display name, assigned territory and appointment dates to signed-in BUKLOD members. Not a government credential.')}
 {hub.appointments.filter(x=>canPlanCampaign(x.status)).map(x=><View key={'id-'+x.id} style={{gap:6}}>{button('Issue / show ID for '+x.territory,()=>void queryAction('buklod_ccs_issue_credential_v1',{p_appointment:x.id},data=>{const code=normalizeCoordinatorCredential(String(data??''));if(code)setCredential({appointment:x.id,code});}))}{button('Disable shared verification code',()=>void submit('buklod_ccs_revoke_credential_v1',{p_appointment:x.id},()=>setCredential(null)))}</View>)}
 {credential&&<View style={{alignItems:'center',gap:8}}><BuklodQrMatrix value={'BUKLOD-CCS:'+credential.code}/>{txt('BUKLOD-CCS:'+credential.code)}{button('Share verification code',()=>void Share.share({message:'Verify my BUKLOD coordinator appointment in the Coordinator Hub: BUKLOD-CCS:'+credential.code}))}{button('Hide ID',()=>setCredential(null))}</View>}
 {heading('Verify a coordinator appointment')}
 {field(verifyCode,s=>{setVerifyCode(s);setVerified(null);},'Paste BUKLOD-CCS code',64)}
 {button('Verify online',()=>{const code=normalizeCoordinatorCredential(verifyCode);if(code){setVerified(null);void queryAction('buklod_ccs_verify_credential_v1',{p_code:code},setVerified);}},!normalizeCoordinatorCredential(verifyCode))}
 {verified&&<>{txt(verified.valid?'Verified active BUKLOD appointment: '+verified.display_name+' • '+verified.territory+' • '+verified.geo_level:'Code is invalid, disabled or appointment inactive.')}{verified.valid&&txt('Term ends '+verified.expires_at?.slice(0,10))}</>}
 {orientation?.eligible&&<>{heading('Coordinator leadership orientation')}{txt('Four practical topics: marketing, consent, responsible incentives and coordinator welfare. This is an internal completion record, not Academy UC or an academic certificate.')}
 {orientation.completed?txt('Orientation completed.'): <>{COORDINATOR_ORIENTATION.map((q,i)=><View key={i} style={{gap:6}}>{txt(q.lesson)}{txt(q.question)}{q.choices.map((choice,j)=><View key={j}>{button((answers[i]===j?'Selected: ':'')+choice,()=>setAnswers(old=>({...old,[i]:j})))}</View>)}</View>)}
 {button('Submit orientation assessment',()=>void queryAction('buklod_ccs_orientation_submit_v1',{p_answers:COORDINATOR_ORIENTATION.map((_,i)=>answers[i])},data=>{setOrientationFeedback(data===true?'Orientation completed.':'Review the lessons and try again.');if(data===true)void load();}),COORDINATOR_ORIENTATION.some((_,i)=>answers[i]===undefined))}{!!orientationFeedback&&txt(orientationFeedback)}</>}
 {button('Explore BUKLOD Academy',()=>router.push('/academy' as any))}
 </>}
 {heading('Coordinator incentives')}{txt('Approved target: ₱30 per qualified direct referral. Territorial reward: ₱1 barangay, ₱0.50 city/municipality, ₱0.30 province. Separate from AdMob; Admin records manual payments. Activation pending finance verification.')}
 {territorialBalance&&<>{txt('Territorial accrued: ₱'+(territorialBalance.accrued_centavos/100).toFixed(2))}{txt('Reserved for manual payout: ₱'+(territorialBalance.reserved_centavos/100).toFixed(2))}{txt('Recorded paid: ₱'+(territorialBalance.paid_centavos/100).toFixed(2))}{txt('Under review: ₱'+(territorialBalance.under_review_centavos/100).toFixed(2))}</>}
 {payments.length>0&&<>{heading('My payment history')}{payments.map(p=><View key={p.id}>{txt('₱'+(p.amount_centavos/100).toFixed(2)+' • '+p.recorded_at.slice(0,10)+' • '+p.external_ref)}</View>)}</>}
 {hub.admin&&<>{heading('Admin — manual territorial payments')}{txt('Select a batch, verify funding and recipient outside BUKLOD, then record only an already completed external transfer. No money is sent by this screen.')}
 {enrollmentHealth?<>{txt('Automatic territorial processing: '+(enrollmentHealth.territorial_enabled?'Enabled':'Disabled'))}{txt('Enhanced referral policy: '+(enrollmentHealth.referral_enabled?'Enabled':'Disabled'))}{txt('Registration queue: '+enrollmentHealth.pending+' pending, '+enrollmentHealth.review+' for review, '+enrollmentHealth.credited+' reconciled, '+enrollmentHealth.excluded+' excluded')}</>:txt('Enrollment adapter status unavailable. No activation is implied.')}
 {funding&&<>{txt('Recorded funding available: ₱'+(funding.available_centavos/100).toFixed(2))}{txt('Reserved: ₱'+(funding.reserved_centavos/100).toFixed(2))}{txt('Paid: ₱'+(funding.paid_centavos/100).toFixed(2))}</>}
 {field(fundAmount,setFundAmount,'Actual funds received (PHP, e.g. 100.00)',16)}{field(fundRef,setFundRef,'Unique verified funding receipt reference',120)}
 {button('Record existing Admin funding',()=>void submit('buklod_ccs_admin_record_funding_v1',{p_amount_centavos:Math.round(Number(fundAmount)*100),p_ref:fundRef},()=>{setFundAmount('');setFundRef('');}),!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(fundAmount.trim())||Number(fundAmount)<=0||Number(fundAmount)>10000000||fundRef.trim().length<5)}
 {payoutQueue.map(q=><View key={q.holder}>{button('Prepare '+q.credit_count+' credits • ₱'+(q.amount_centavos/100).toFixed(2)+' • '+q.holder,()=>{if(locked.current)return;locked.current=true;setBusy(true);setPayoutBatch(null);setPaymentRef('');payoutKey.current='';void (async()=>{try{const result=await supabase.rpc('buklod_ccs_admin_payout_batch_v1',{p_holder:q.holder});if(result.error||!result.data)throw Error('Unavailable');if(active.current)setPayoutBatch({...result.data,holder:q.holder});}catch{if(active.current)setError('Cannot prepare payment batch.');}finally{locked.current=false;if(active.current)setBusy(false);}})();})}</View>)}
 {payoutBatch&&<>{txt('Prepared batch: '+payoutBatch.credit_ids.length+' credits • ₱'+(payoutBatch.amount_centavos/100).toFixed(2))}{field(paymentRef,s=>{setPaymentRef(s);payoutKey.current='';},'Completed external payment reference',120)}
 {button('Record completed manual payment',()=>{void submit('buklod_ccs_record_territorial_payment_v1',{p_id:payoutBatch.batch_id,p_holder:payoutBatch.holder,p_credit_ids:payoutBatch.credit_ids,p_amount_centavos:payoutBatch.amount_centavos,p_external_ref:paymentRef},()=>{setPayoutBatch(null);setPaymentRef('');payoutKey.current='';});},paymentRef.trim().length<5||!payoutBatch.credit_ids.length)}
 {field(cancelReason,setCancelReason,'Cancellation reason — no external money sent',1000)}{button('Release reservation — I confirm no transfer was made',()=>void submit('buklod_ccs_admin_cancel_batch_v1',{p_id:payoutBatch.batch_id,p_reason:cancelReason,p_confirm_no_transfer:true},()=>{setPayoutBatch(null);setPaymentRef('');setCancelReason('');}),cancelReason.trim().length<10)}{button('Close preview (reservation remains)',()=>{setPayoutBatch(null);setPaymentRef('');setCancelReason('');})}</>}
 </>}
 {portfolioHub&&<>{heading('Leadership competency portfolio')}{txt('Outreach, consent and safeguarding, planning and improvement. Internal verified evidence only; no Academy UC or academic certificate.')}
 {orientation?.completed&&hub.appointments.some(x=>canPlanCampaign(x.status))&&<>
 {campaigns?.mine.filter(c=>c.status==='VERIFIED').map(c=><View key={c.id}>{button((portfolioCampaign===c.id?'Selected: ':'')+c.title,()=>{setPortfolioCampaign(c.id);setPortfolioRevision(null);portfolioKey.current='';})}</View>)}
 {field(portfolioOutreach,s=>{setPortfolioOutreach(s);portfolioKey.current='';},'Verified outreach outcome (50+ characters)')}
 {field(portfolioConsent,s=>{setPortfolioConsent(s);portfolioKey.current='';},'Consent and safeguarding (50+ characters)')}
 {field(portfolioReflection,s=>{setPortfolioReflection(s);portfolioKey.current='';},'Planning and improvement (50+ characters)')}
 {button(portfolioRevision?'Resubmit revised portfolio':'Submit leadership portfolio',()=>{const ap=hub.appointments.find(x=>canPlanCampaign(x.status));if(!ap)return;const payload={p_outreach:portfolioOutreach,p_consent:portfolioConsent,p_reflection:portfolioReflection};portfolioKey.current ||= Crypto.randomUUID();void submit(portfolioRevision?'buklod_ccs_portfolio_revise_v1':'buklod_ccs_portfolio_submit_v1',portfolioRevision?{p_id:portfolioRevision.id,p_version:portfolioRevision.version,...payload}:{p_id:portfolioKey.current,p_appointment:ap.id,p_campaign:portfolioCampaign,...payload},()=>{portfolioKey.current='';setPortfolioRevision(null);setPortfolioOutreach('');setPortfolioConsent('');setPortfolioReflection('');});},!portfolioCampaign||[portfolioOutreach,portfolioConsent,portfolioReflection].some(s=>s.trim().length<50))}</>}
 {heading('Internal leadership completion credential')}{txt('Optional signed-in verification, not academic accreditation, UC, government ID or professional license. Issuance shares your display name and completion version with anyone who has the code.')}
 {portfolioHub.mine.filter(p=>p.status==='VERIFIED').map(p=><View key={'cert-'+p.id}>{button('Generate completion credential',()=>void queryAction('buklod_ccs_leadership_credential_v1',{p_portfolio:p.id},data=>setLeadershipCode(String(data))))}</View>)}
 {!!leadershipCode&&<>{txt('BUKLOD-LEADERSHIP:'+leadershipCode)}<BuklodQrMatrix value={'BUKLOD-LEADERSHIP:'+leadershipCode}/>{button('Share verification code',()=>void Share.share({message:'BUKLOD-LEADERSHIP:'+leadershipCode}))}{button('Revoke completion verification',()=>void submit('buklod_ccs_leadership_revoke_v1',{},()=>setLeadershipCode('')))}</>}
 {field(leadershipInput,setLeadershipInput,'Leadership verification code',100)}{button('Verify leadership completion',()=>{const code=leadershipInput.trim().replace(/^BUKLOD-LEADERSHIP:/i,'');void queryAction('buklod_ccs_leadership_verify_v1',{p_code:code},setLeadershipVerification);},!(/^(?:BUKLOD-LEADERSHIP:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadershipInput.trim())))}
 {leadershipVerification&&txt(leadershipVerification.valid?'Verified internal completion: '+leadershipVerification.display_name+' • '+leadershipVerification.curriculum_version:'Invalid or revoked completion code')}
 {portfolioHub.mine.map(p=><View key={p.id}>{txt(p.campaign_title+' • '+p.status+(p.score!=null?' • '+p.score+'/100':''))}{!!p.review_note&&txt(p.review_note)}{p.status==='RETURNED'&&button('Revise portfolio',()=>{setPortfolioRevision(p);setPortfolioCampaign(p.campaign_id);setPortfolioOutreach(p.outreach);setPortfolioConsent(p.consent);setPortfolioReflection(p.reflection);})}</View>)}
 {hub.admin&&portfolioHub.review.map(p=>{const g=portfolioGrades[p.id]??{outreach:'',consent:'',planning:'',note:''};const edit=(k:keyof typeof g,s:string)=>setPortfolioGrades(old=>({...old,[p.id]:{...g,[k]:s}}));return <View key={p.id} style={{gap:6}}>{txt(p.campaign_title+' • '+p.holder)}{txt(p.outreach)}{txt(p.consent)}{txt(p.reflection)}
 {field(g.outreach,s=>edit('outreach',s),'Outreach score 0–100',3)}{field(g.consent,s=>edit('consent',s),'Safeguarding score 0–100',3)}{field(g.planning,s=>edit('planning',s),'Planning score 0–100',3)}{field(g.note,s=>edit('note',s),'Documented independent assessment')}
 {button('Assess leadership competencies',()=>void submit('buklod_ccs_portfolio_review_v1',{p_id:p.id,p_version:p.version,p_outreach:Number(g.outreach),p_consent:Number(g.consent),p_planning:Number(g.planning),p_note:g.note},()=>{}),[g.outreach,g.consent,g.planning].some(s=>!/^\d{1,3}$/.test(s)||Number(s)>100)||g.note.trim().length<30)}</View>})}
 </>}
  {serviceEvidence&&<>{heading('Verified service recognition')}{txt('Evidence-based service recognition. Proposed values are not credited until the applicable policy is activated and independently verified.')}
 {serviceEvidence.orientation_completed&&txt('Orientation completed — proposed '+serviceEvidence.proposed_orientation_bp+' BP')}
 {serviceEvidence.verified_activities.map(x=><View key={x.id}>{txt(x.title+' — proposed '+x.proposed_bp+' BP')}</View>)}</>}
 {serviceReview&&<>{heading('Service reward evidence and review')}{txt('Evidence verification does not issue BP. A separate authorized award operator and active canonical rules are required. No private complaints or personal information.')}
 {hub.appointments.some(x=>canPlanCampaign(x.status))&&<>
 {['WEEKLY_REPORT','MONTHLY_REPORT','RESOLVED_CONCERN','VOLUNTEER_DEVELOPMENT','OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT'].map(k=><View key={k}>{button((serviceKind===k?'Selected: ':'')+k,()=>{setServiceKind(k);serviceKey.current='';})}</View>)}
 {['WEEKLY_REPORT','MONTHLY_REPORT','OUTSTANDING_MONTHLY'].includes(serviceKind)&&field(servicePeriod,s=>{setServicePeriod(s);serviceKey.current='';},'Completed period start YYYY-MM-DD',10)}
 {['VOLUNTEER_DEVELOPMENT','EXCEPTIONAL_PROJECT'].includes(serviceKind)&&campaigns?.mine.filter(c=>c.status==='VERIFIED').map(c=><View key={c.id}>{button((serviceCampaign===c.id?'Selected: ':'')+c.title,()=>{setServiceCampaign(c.id);serviceKey.current='';})}</View>)}
 {serviceKind==='RESOLVED_CONCERN'&&field(serviceRef,s=>{setServiceRef(s);serviceKey.current='';},'Non-confidential community assistance record reference',100)}
 {field(serviceDescription,s=>{setServiceDescription(s);serviceKey.current='';},'Documented service outcome and evidence; no private details')}
 {button('Submit service evidence',()=>{const ap=hub.appointments.find(x=>canPlanCampaign(x.status));if(!ap)return;serviceKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_submit_service_evidence_v1',{p_id:serviceKey.current,p_appointment:ap.id,p_kind:serviceKind,p_period:['WEEKLY_REPORT','MONTHLY_REPORT','OUTSTANDING_MONTHLY'].includes(serviceKind)?servicePeriod:null,p_campaign:['VOLUNTEER_DEVELOPMENT','EXCEPTIONAL_PROJECT'].includes(serviceKind)?serviceCampaign:null,p_ref:serviceKind==='RESOLVED_CONCERN'?serviceRef:null,p_description:serviceDescription},()=>{serviceKey.current='';setServiceDescription('');});},serviceDescription.trim().length<30||(['WEEKLY_REPORT','MONTHLY_REPORT','OUTSTANDING_MONTHLY'].includes(serviceKind)&&!/^\d{4}-\d{2}-\d{2}$/.test(servicePeriod))||(['VOLUNTEER_DEVELOPMENT','EXCEPTIONAL_PROJECT'].includes(serviceKind)&&!serviceCampaign)||(serviceKind==='RESOLVED_CONCERN'&&!serviceRef.trim()))}</>}
 {serviceReview.mine.map(x=><View key={x.id}>{txt(x.kind+' • '+x.status+' • proposed '+x.proposed_bp+' BP')}{!!x.review_note&&txt(x.review_note)}{x.status==='PENDING'&&button('Withdraw evidence',()=>void submit('buklod_ccs_withdraw_service_evidence_v1',{p_id:x.id},()=>{}))}</View>)}
 {serviceReceipts.map((x,i)=><View key={x.created_at+x.kind+i}>{txt(x.kind+' • '+x.points+' BP • '+x.state+' • '+x.claim_state)}</View>)}
 {hub.admin&&<>{heading('Independent service evidence review')}
 {serviceReview.review.map(x=><View key={x.id} style={{gap:6}}>{txt(x.kind+' • '+x.holder+' • proposed '+x.proposed_bp+' BP')}{txt(x.description)}{!!x.period_start&&txt('Period: '+x.period_start)}{!!x.evidence_ref&&txt('Evidence ref: '+x.evidence_ref)}{!!x.campaign_id&&txt('Campaign: '+x.campaign_id)}
 {field(serviceNotes[x.id]??'',s=>setServiceNotes(old=>({...old,[x.id]:s})),'Independent review findings')}{[true,false].map(accept=><View key={String(accept)}>{button(accept?'Verify evidence only':'Decline evidence',()=>void submit('buklod_ccs_review_service_evidence_v1',{p_id:x.id,p_accept:accept,p_note:serviceNotes[x.id]},()=>setServiceNotes(old=>({...old,[x.id]:''}))), (serviceNotes[x.id]??'').trim().length<30)}</View>)}</View>)}
 {heading('Canonical service BP administration')}{txt(serviceReview.enabled?'Enabled — canonical rules still required':'Standby disabled — no awards can be issued')}
 {serviceReview.awardable.map(x=>{const k=x.holder+':'+x.kind+':'+(x.source_id??'');return <View key={k} style={{gap:6}}>{txt(x.label+' • '+x.holder+' • '+x.points+' BP')}{field(serviceNotes[k]??'',s=>setServiceNotes(old=>({...old,[k]:s})),'Verified source evidence and award reason')}{button('Issue canonical pending BP',()=>void submit('buklod_ccs_admin_award_service_bp_v1',{p_holder:x.holder,p_kind:x.kind,p_source:x.source_id,p_note:serviceNotes[k]},()=>setServiceNotes(old=>({...old,[k]:''}))),!serviceReview.enabled||(['OUTSTANDING_MONTHLY','EXCEPTIONAL_PROJECT'].includes(x.kind)&&!serviceReview.exceptional_enabled)||(serviceNotes[k]??'').trim().length<20)}</View>})}
 {serviceReview.awards.map(x=><View key={x.ledger_id} style={{gap:6}}>{txt(x.kind+' • '+x.holder+' • '+x.points+' BP • '+x.claim_state)}{field(serviceNotes[x.ledger_id]??'',s=>setServiceNotes(old=>({...old,[x.ledger_id]:s})),'Independent final invalidation evidence')}{button('Review invalidation — no automatic claimed debit',()=>void submit('buklod_ccs_admin_invalidate_service_bp_v1',{p_ledger:x.ledger_id,p_reason:serviceNotes[x.ledger_id]},()=>setServiceNotes(old=>({...old,[x.ledger_id]:''}))), (serviceNotes[x.ledger_id]??'').trim().length<20)}</View>)}</>}
 </>}
  {assistance&&<>{heading('Coordinator welfare assistance')}
 {txt('Separate independently approved welfare budget. Requests are subject to available funds and review; no guaranteed assistance, automatic transfer or emergency dispatch. Avoid medical details and personal documents in this form.')}
 {hub.appointments.filter(x=>['ACTIVE','LEAVE'].includes(x.status??'')).map(x=><View key={'aid-'+x.id}>{button((aidAppointment===x.id?'Selected: ':'')+x.territory,()=>{setAidAppointment(x.id);aidKey.current='';})}</View>)}
 {hub.appointments.some(x=>['ACTIVE','LEAVE'].includes(x.status??''))&&<>{['EMERGENCY','MEDICAL','TRANSPORT','DATA','PROJECT','BEREAVEMENT','SCHOLARSHIP','ACCIDENT_INSURANCE'].map(c=><View key={c}>{button((aidCategory===c?'Selected: ':'')+c,()=>{setAidCategory(c);aidKey.current='';})}</View>)}
 {field(aidAmount,s=>{setAidAmount(s);aidKey.current='';},'Requested amount (PHP)',12)}{field(aidReason,s=>{setAidReason(s);aidKey.current='';},'Brief justification; no sensitive records')}
 {button('Request welfare assistance',()=>{aidKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_assistance_request_v1',{p_id:aidKey.current,p_appointment:aidAppointment,p_category:aidCategory,p_amount:Math.round(Number(aidAmount)*100),p_reason:aidReason},()=>{aidKey.current='';setAidAmount('');setAidReason('');});},!aidAppointment||!/^\d{1,7}(\.\d{1,2})?$/.test(aidAmount)||Number(aidAmount)<=0||aidReason.trim().length<10)}</>}
 {assistance.mine.map(x=><View key={x.id} style={{gap:6}}>{txt(x.category+' • '+x.status+' • ₱'+(x.requested_centavos/100).toFixed(2))}{!!x.approved_centavos&&txt('Approved amount: ₱'+(x.approved_centavos/100).toFixed(2))}{!!x.review_note&&txt(x.review_note)}{!!x.settlement_ref&&txt('Manual payment reference: '+x.settlement_ref)}
 {['REQUESTED','RECOMMENDED'].includes(x.status)&&button('Withdraw request',()=>void submit('buklod_ccs_assistance_transition_v1',{p_id:x.id,p_action:'WITHDRAW',p_amount:null,p_note:'Voluntarily withdrawn by applicant',p_ref:null,p_no_transfer:false},()=>{}))}</View>)}
 {hub.admin&&<>{heading('Welfare finance review')}{txt('Independently approved available funds: ₱'+((assistance.available_centavos??0)/100).toFixed(2))}
 {field(welfareFundAmount,setWelfareFundAmount,'Received welfare funds (PHP)',12)}{field(welfareFundRef,setWelfareFundRef,'Actual external funding reference',160)}
 {button('Record funding for independent approval',()=>void submit('buklod_ccs_welfare_funding_v1',{p_amount:Math.round(Number(welfareFundAmount)*100),p_ref:welfareFundRef},()=>{setWelfareFundAmount('');setWelfareFundRef('');}),!/^\d{1,8}(\.\d{1,2})?$/.test(welfareFundAmount)||Number(welfareFundAmount)<=0||welfareFundRef.trim().length<5)}
 {assistance.funding.map(f=><View key={f.id}>{txt(f.funding_ref+' • ₱'+(f.amount_centavos/100).toFixed(2))}{button('Confirm actual funding independently',()=>void submit('buklod_ccs_welfare_funding_approve_v1',{p_id:f.id},()=>{}))}</View>)}
 {assistance.queue.map(x=><View key={x.id} style={{gap:6}}>{txt(x.category+' • '+x.status+' • ₱'+(x.requested_centavos/100).toFixed(2))}{txt(x.justification??'')}{!!x.review_note&&txt(x.review_note)}
 {field(aidNotes[x.id]??'',s=>setAidNotes(old=>({...old,[x.id]:s})),'Review or settlement reason')}
 {x.status==='APPROVED'&&field(aidRefs[x.id]??'',s=>setAidRefs(old=>({...old,[x.id]:s})),'Completed external transfer reference',160)}
 {(x.status==='REQUESTED'?['RECOMMEND','DECLINE']:x.status==='RECOMMENDED'?['APPROVE','DECLINE']:['SETTLE','CANCEL']).map(action=><View key={action}>{button(action==='SETTLE'?'Record completed external payment':action==='CANCEL'?'Cancel — confirm no transfer occurred':action,()=>void submit('buklod_ccs_assistance_transition_v1',{p_id:x.id,p_action:action,p_amount:x.approved_centavos??x.requested_centavos,p_note:aidNotes[x.id],p_ref:aidRefs[x.id]??null,p_no_transfer:action==='CANCEL'},()=>setAidNotes(old=>({...old,[x.id]:''}))), (aidNotes[x.id]??'').trim().length<10||(action==='SETTLE'&&(aidRefs[x.id]??'').trim().length<5))}</View>)}</View>)}</>}
 </>}
 {heading('Welfare & protection')}{txt('Confidential request to central administration. No guaranteed financial assistance. No emergency dispatch; contact local emergency services if immediate danger.')}
 {welfare&&hub.appointments.length>0&&<>{txt('Optional wellbeing check-ins — no effect on rank, appointment, or rewards.')}{button(welfare.enabled?'Turn off wellbeing check-ins':'Enable wellbeing check-ins',()=>void submit('buklod_ccs_welfare_preference_v1',{p_enabled:!welfare.enabled},()=>{}))}{welfare.enabled&&<>{welfare.due_days>0&&txt('Would you like support or some rest? You may check in or submit a confidential support request.')}{button('I have checked in',()=>void submit('buklod_ccs_welfare_checkin_v1',{},()=>{}))}</>}</>}
 {hub.appointments.length>0&&<>{categories.map(c=><View key={c}>{button((c===category?'Selected: ':'')+c,()=>{setCategory(c);caseKey.current='';})}</View>)}
 {field(message,s=>{setMessage(s);caseKey.current='';},'Describe the concern. Share only necessary information.',4000)}
 {button('Submit confidential request',()=>{caseKey.current ||= Crypto.randomUUID();void submit('buklod_ccs_case_v1',{p_id:caseKey.current,p_appointment:appointment,p_category:category,p_message:message},()=>{setMessage('');caseKey.current='';});},!appointment||message.trim().length<10)}</>}
 {hub.cases.map(x=><View key={x.id}>{txt(x.category+' — '+x.status)}{!!x.resolution&&txt(x.resolution)}</View>)}
 {protection&&<>{heading('Independent protection and appeals')}
 {txt('Protection and appeal details are visible only to you and the explicitly assigned reviewer. Central administration sees assignment status, not the complaint text. You can request a different reviewer without penalty.')}
 {protection.mine.map(c=><View key={c.id} style={{gap:6}}>{txt(c.category+' • '+c.status)}{txt(c.message)}{!!c.resolution&&txt(c.resolution)}{c.status==='OPEN'&&c.assigned&&button('Request a different reviewer',()=>void submit('buklod_ccs_protection_recuse_v1',{p_case:c.id},()=>{}))}</View>)}
 {protection.assigned.map(c=><View key={c.id} style={{gap:6}}>{txt('Assigned confidential review: '+c.category)}{txt(c.message)}{field(protectionNotes[c.id]??'',s=>setProtectionNotes(old=>({...old,[c.id]:s})),'Confidential reason and support plan')}
 {button('Resolve with support plan',()=>void submit('buklod_ccs_protection_resolve_v1',{p_case:c.id,p_accept:true,p_note:protectionNotes[c.id]},()=>{}),(protectionNotes[c.id]??'').trim().length<10)}
 {button('Decline with explanation',()=>void submit('buklod_ccs_protection_resolve_v1',{p_case:c.id,p_accept:false,p_note:protectionNotes[c.id]},()=>{}),(protectionNotes[c.id]??'').trim().length<10)}
 {button('Recuse from this case',()=>void submit('buklod_ccs_protection_recuse_v1',{p_case:c.id},()=>{}))}</View>)}
 {hub.admin&&<>{txt('Appoint a trusted independent reviewer using their verified BUKLOD account ID. This grants only assigned protection review, not Admin authority.')}
 {field(reviewerId,setReviewerId,'Reviewer account UUID',36)}
 {button('Authorize independent reviewer',()=>void submit('buklod_ccs_protection_reviewer_v1',{p_reviewer:reviewerId.trim(),p_enabled:true},()=>setReviewerId('')),!/^[0-9a-f-]{36}$/i.test(reviewerId.trim()))}
 {protection.reviewers.map(r=><View key={r.user_id}>{txt(r.user_id+' • '+(r.enabled?'Enabled':'Disabled'))}{r.enabled&&button('Disable reviewer',()=>void submit('buklod_ccs_protection_reviewer_v1',{p_reviewer:r.user_id,p_enabled:false},()=>{}))}</View>)}
 {protection.queue.map(c=><View key={c.id} style={{gap:6}}>{txt(c.category+' • '+c.id+' • '+(c.reviewer?'Assigned':'Awaiting reviewer'))}{protection.reviewers.filter(r=>r.enabled).map(r=><View key={r.user_id}>{button('Assign '+r.user_id,()=>void submit('buklod_ccs_protection_assign_v1',{p_case:c.id,p_reviewer:r.user_id},()=>{}))}</View>)}</View>)}</>}
 </>}
  {heading('Your rights')}{txt('Dignity, fair evaluation, privacy, reasonable workload, leave, voluntary resignation, protection against retaliation and fair review.')}{hub.appointments.length>0&&(rightsAccepted?txt('Rights notice acknowledged (not a waiver).'):button('Acknowledge rights notice — no waiver',()=>void submit('buklod_ccs_acknowledge_rights_v1',{},()=>{})))}
 {hub.admin&&<>{heading('Central review queue')}{field(note,setNote,'Required decision or resolution reason')}
 {[...hub.review_applications,...hub.review_cases].map(x=>{const isCase=!!x.category;return <View key={x.id} style={{gap:8,padding:10,borderWidth:1,borderColor:theme.textMuted,borderRadius:8}}>{txt((x.territory??x.category??'')+' • '+(x.applicant??x.owner_id??''))}{txt(x.statement??x.message??'')}
 {button('Approve / resolve',()=>void submit(isCase?'buklod_ccs_resolve_v1':'buklod_ccs_decide_v1',{p_id:x.id,[isCase?'p_accept':'p_approve']:true,p_note:note},()=>setNote('')),note.trim().length<5)}
 {button('Decline with reason',()=>void submit(isCase?'buklod_ccs_resolve_v1':'buklod_ccs_decide_v1',{p_id:x.id,[isCase?'p_accept':'p_approve']:false,p_note:note},()=>setNote('')),note.trim().length<5)}
 </View>})}</>}
 </>}
 </ScrollView>;
}

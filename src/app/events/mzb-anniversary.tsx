import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { BuklodNetworkNotice, useReconnectRead } from '@/components/BuklodNetworkNotice';
import { NO_NETWORK, requestFailureMessage } from '@/lib/buklodNetworkQuality';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { mzbPrizeActions, mzbPrizeReceiptMatches, type MzbPrizeAction, type MzbPrizeNotice, canReviewMzbPrizeCorrection, mzbPrizeDisplay, PLANNED_MZB_PRIZE } from '@/lib/mzbAnniversaryPrize';

type Phase = 'pending' | 'open' | 'closed' | 'drawn';
type Draw = { slot: string; display_name: string; eligible_count: number; drawn_at: string; draw_seed: string; pool_sha256: string };
type Snapshot = {
 phase: Phase; joined: boolean; eligible: boolean; sponsor?: string; prize?: string;
 authorization_reference?: string; qualification_start?: string;
 slots: string[]; total_slots: number; next_before_slot?: string | null;
 has_participants?: boolean; prize_notice?: MzbPrizeNotice;
 winner?: Draw | null; is_winner?: boolean; claimed?: boolean;
};
type Claim = { claimed_at?: string; name?: string; phone?: string; address?: string };
type Loaded = { owner: string; value: Snapshot };
const PRIZE_CHOICE = 'save_my_mzb_2027_prize_choice_v1';
const prizeLabel: Record<MzbPrizeAction,string> = {
 propose:'PUBLISH PRIZE NOTICE', apply:'APPLY AGREED CHANGE', keep:'KEEP ORIGINAL TERMS',
 accept:'ACCEPT PHONE PROPOSAL', withdraw:'WITHDRAW FROM GIVEAWAY', join:'ACCEPT PHONE AND JOIN',
};
const prizeReview: Record<MzbPrizeAction,string> = {
 propose:'Show this notice on the event page. This records your account and the original terms. No entry or prize changes now.',
 apply:'Confirm you verified sponsor and regulatory approval for the change. This makes the phone the official prize. Entrants can no longer revoke acceptance.',
 keep:'Keep the original terms and your entry. This revokes any previous acceptance of the phone proposal.',
 accept:'If everyone remaining agrees and the admin confirms, your prize changes from 10000 to Infinix HOT 60i 5G. Your entry and slot numbers stay the same.',
 withdraw:'Permanently leave the giveaway. All your slots will be excluded. History is retained and you cannot rejoin. To keep your entry, cancel and keep the original terms.',
 join:'Join under the updated prize of Infinix HOT 60i 5G and the displayed mechanics.',
};
const CORRECT_PRIZE = 'admin_correct_mzb_anniversary_2027_prize_v1';
const slotNumber = (value: string) => value.padStart(6, '0');

function Button({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
 return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
  style={[s.button, disabled && s.disabled]} onPress={onPress}><Text style={s.buttonText}>{label}</Text></Pressable>;
}
function Field({ label, value, onChangeText, maxLength, multiline = false, phone = false }:
 { label: string; value: string; onChangeText: (v: string) => void; maxLength: number; multiline?: boolean; phone?: boolean }) {
 return <View style={{ gap: 5 }}><Text style={s.note}>{label}</Text>
  <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} maxLength={maxLength}
   multiline={multiline} keyboardType={phone ? 'phone-pad' : 'default'} style={[s.input, multiline && { minHeight: 90, textAlignVertical: 'top' }]} /></View>;
}

export default function MzbAnniversary2027() {
 const { user, hasRole } = useAuth();
 const uid = user?.id;
 const admin = hasRole('system_admin');
 const generation = useRef(0), inFlight = useRef(false);
 const [loaded, setLoaded] = useState<Loaded | null>(null);
 const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [failure, setError] = useState('');
 const error = failure === NO_NETWORK ? '' : failure;
 const [sponsor, setSponsor] = useState(''), [prize, setPrize] = useState(''), [authorization, setAuthorization] = useState('');
 const [start, setStart] = useState('2026-12-30');
 const [prizeAction,setPrizeAction] = useState<MzbPrizeAction | null>(null);
 const [confirm, setConfirm] = useState<'activate' | 'draw' | 'claim' | 'correctPrize' | null>(null);
 const [name, setName] = useState(''), [phone, setPhone] = useState(''), [address, setAddress] = useState('');
 const [delivery, setDelivery] = useState<{owner:string; value:Claim}|null>(null);
 const data = loaded && loaded.owner === uid ? loaded.value : null;
 const displayPrize = mzbPrizeDisplay(data);
 const notice = data?.prize_notice;
 const withdrawn = notice?.choice==='withdraw';
 const actions = uid ? mzbPrizeActions(admin,data) : [];
 const canReviewPrize = canReviewMzbPrizeCorrection(admin, data);
 const privateDelivery = delivery && delivery.owner === uid && admin ? delivery.value : null;

 const read = useCallback(async (offline: boolean, before?: string): Promise<'offline' | void> => {
  const request = ++generation.current;
  if (!uid) { setLoading(false); return; }
  setLoading(true); setError('');
  setPrizeAction(null);
  setConfirm(previous => previous === 'correctPrize' ? null : previous);
  if (offline) {
   setLoading(false); setError(NO_NETWORK);
   setConfirm(null);
   return 'offline';
  }
  try {
   const {data: result, error: err} = await (supabase as any).rpc('get_my_mzb_anniversary_2027_v1', {p_before_slot: before ?? null});
   if (err) throw err;
   if (request !== generation.current) return;
   if (!result || !Array.isArray(result.slots)) throw new Error('Invalid event response.');
   const value = result as Snapshot;
   setLoaded(previous => ({
    owner: uid, value: before && previous?.owner === uid && previous.value.phase === value.phase
     ? {...value, slots: [...new Set([...previous.value.slots, ...value.slots])]} : value,
   }));
  } catch(e) {
   if (request === generation.current) {
    const message = requestFailureMessage(e, 'Event unavailable. Please retry.');
    setError(message);
    if (message === NO_NETWORK) return 'offline';
    setLoaded(null);
   }
  } finally { if (request === generation.current) setLoading(false); }
 }, [uid]);
 const refresh = useReconnectRead(uid, loading || busy, read);

 const clearPrivate = useCallback(() => {
  setName('');setPhone('');setAddress('');setDelivery(null);setConfirm(null);setPrizeAction(null);
  setSponsor('');setPrize('');setAuthorization('');setStart('2026-12-30');
 }, []);
 useFocusEffect(useCallback(() => {
  clearPrivate(); void refresh();
  return () => {generation.current += 1;clearPrivate();};
 }, [refresh, clearPrivate]));

 const run = async (rpc: string, args: Record<string, string|null> = {}, isPrivate = false) => {
  if (!uid || inFlight.current) return;
  if (rpc === CORRECT_PRIZE && (!canReviewPrize || loading || confirm !== 'correctPrize')) return;
  if (rpc === PRIZE_CHOICE && (loading || !prizeAction || !actions.includes(prizeAction) ||
    args.p_action!==prizeAction || args.p_expected_actor!==uid)) return;
  setPrizeAction(null);
  inFlight.current = true; setBusy(true); setError(''); setConfirm(null);
  const request = generation.current;
  try {
   const {data: result, error: err} = await (supabase as any).rpc(rpc, args);
   if (err) throw err;
   if (request !== generation.current) return;
   if (rpc === PRIZE_CHOICE && !mzbPrizeReceiptMatches(result,prizeAction!,args.p_notice)) {
    throw new Error('Choice unconfirmed. Refresh the event to check your decision.');
   }
   if (rpc === CORRECT_PRIZE && (result?.corrected !== true || result.prize !== PLANNED_MZB_PRIZE)) {
    throw new Error('Prize change unconfirmed. Refresh the event to check the official record.');
   }
   if (isPrivate) setDelivery({owner:uid,value:result as Claim});
   else {setName('');setPhone('');setAddress('');await refresh();}
  } catch(e) { if (request === generation.current) setError(requestFailureMessage(e, 'Please retry.')); }
  finally {inFlight.current=false;setBusy(false);}
 };
 const canActivate = admin && data?.phase === 'pending' && sponsor.trim().length>=2 && prize.trim().length>=3
  && authorization.trim().length>=8 && /^\d{4}-\d{2}-\d{2}$/.test(start);
 const canClaim = data?.phase==='drawn' && data.is_winner && !data.claimed &&
  name.trim().length>=2 && phone.trim().length>=8 && address.trim().length>=12;

 return <ScrollView style={{backgroundColor:'#F3F8F4'}} contentContainerStyle={s.page}>
  <Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={s.heading}>‹ Back</Text></Pressable>
  <View style={s.hero}>
   <Text style={s.title}>MZB ANNIVERSARY GIVEAWAY 2027</Text>
   <Text style={s.heroText}>Powered by BUKLOD · Grand draw June 12, 2027</Text>
   <View accessible style={s.prize}>
    <Text style={s.heroText}>{displayPrize.label}</Text>
    <Text style={s.model}>{displayPrize.model}</Text>
    {displayPrize.status ? <Text style={s.heroText}>{displayPrize.status}</Text> : null}
   </View>
  </View>
  <View style={s.card}>
   <Text style={s.heading}>{!data || data.phase==='pending' ? 'Proposed mechanics' : 'Mechanics'}</Text>
   <Text style={s.note}>Free participation. Join once, then earn one automatic numbered slot for each eligible activity credit, up to five per Philippine calendar day. No purchases, donations, ad clicks or paid entry.</Text>
   <Text style={s.note}>Existing verified faith formation, learning, Bible quiz, KL, and eligible Wall posts/comments/replies count. Logins, chat, reactions, referrals, ad credits and duplicate or invalidated credits do not count.</Text>
   <Text style={s.note}>Keep participating until June 11. More valid slots give you more chances, but every valid slot has exactly the same chance of being selected in the one computerized draw. No guaranteed win.</Text>
   {data?.sponsor ? <Text style={s.note}>Sponsor: {data.sponsor} · Recorded authorization reference (unverified): {data.authorization_reference}</Text> : null}
   {data?.qualification_start ? <Text style={s.note}>Qualifying activities begin {new Date(data.qualification_start).toLocaleDateString('en-PH',{timeZone:'Asia/Manila'})} and close June 11, 2027.</Text> : null}
  </View>
  {!uid ? <Text style={s.note}>Sign in to view your giveaway entries.</Text> : null}
  {failure === NO_NETWORK ? <BuklodNetworkNotice /> : null}
  {loading ? <ActivityIndicator color="#1D6842" /> : null}
  {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
  {uid ? <Button label={data?.joined&&!withdrawn ? 'REFRESH MY SLOTS' : 'REFRESH EVENT STATUS'} disabled={loading||busy} onPress={()=>void refresh()} /> : null}
  {admin && data?.authorization_reference && /^no need/i.test(data.authorization_reference.trim()) ?
   <Text accessibilityRole="alert" style={s.error}>The recorded reference looks like a placeholder. Verify the supporting documents separately. Changing the prize does not establish clearance.</Text> : null}
  {data && (notice || actions.includes('propose')) ? <View style={s.card}>
   <Text style={s.heading}>{withdrawn ? 'You withdrew from the giveaway' :
    notice?.applied ? 'Prize change confirmed' : data.phase==='open' ? 'Proposed prize change' : 'Prize change did not take effect'}</Text>
   <Text style={s.note}>Original prize as displayed · 10000</Text>
   <Text style={s.note}>{notice?.applied ? 'Updated prize' : 'Proposed prize'} · {PLANNED_MZB_PRIZE}</Text>
   {withdrawn ? <Text style={s.note}>Your entry history is saved. Your numbers are excluded and you cannot rejoin.</Text> :
    notice?.applied ? <Text style={s.note}>{notice.choice==='accept'||notice.choice==='join' ? 'You accepted the phone. Your entry and slot numbers are preserved.' : 'Review the prize and mechanics before joining.'}</Text> :
    data.phase==='open' ? <>
     <Text style={s.note}>The original terms stay in place unless every remaining participant accepts and a System Admin confirms the change. No response means no consent. The change gives no extra slots or points.</Text>
     {data.joined ? <Text style={s.note}>{notice?.choice==='accept' ? 'You accepted the proposal. Choose Keep original terms to revoke acceptance before confirmation.' :
       notice?.choice==='keep' ? 'You chose to keep the original terms. Your entry stays active.' : 'You can keep your entry without accepting the phone. You can change your choice until confirmation or the June 11 deadline, whichever comes first.'}</Text> : null}
     {admin && notice ? <Text style={s.note}>{notice.unanimous ? 'All remaining participants accepted. Confirm only with verified authorization for the change.' : 'The proposal does not have unanimous acceptance.'}</Text> : null}
     {!admin && !data.joined && data.eligible ? <Text style={s.note}>Joining now uses the original terms. You can review this proposal after joining.</Text> : null}
    </> : <Text style={s.note}>The original terms remain in effect.</Text>}
   {prizeAction && actions.includes(prizeAction) ? <>
     <Text accessibilityRole="alert" style={prizeAction==='withdraw' ? s.error : s.note}>{prizeReview[prizeAction]}</Text>
     <Button label={'CONFIRM · '+prizeLabel[prizeAction]} disabled={busy||loading}
       onPress={()=>void run(PRIZE_CHOICE,{p_expected_actor:uid!,p_action:prizeAction,
        p_notice:notice?.version ?? null,p_previous:notice?.receipt ?? null})}/>
     <Button label="CANCEL" disabled={busy} onPress={()=>setPrizeAction(null)}/>
   </> : actions.map(action=><Button key={action} label={prizeLabel[action]} disabled={busy||loading}
     onPress={()=>setPrizeAction(action)}/>)}
  </View> : null}
  {canReviewPrize && uid ? <View style={s.card}>
   <Text style={s.heading}>System Admin · Prize correction</Text>
   <Text style={s.note}>Replace the numeric entry “10000” with {PLANNED_MZB_PRIZE}. The server will refuse the change if anyone has joined or any slot or result exists.</Text>
   {confirm==='correctPrize' ? <>
    <Text style={s.note}>The original prize, your account and the owner’s reason will be recorded. Sponsor, authorization and eligibility stay unchanged.</Text>
    <Button label="CONFIRM PRIZE CORRECTION" disabled={busy||loading}
     onPress={()=>void run(CORRECT_PRIZE,{p_expected_admin:uid})}/>
    <Button label="CANCEL" onPress={()=>setConfirm(null)} disabled={busy}/>
   </> : <Button label="REVIEW PRIZE CORRECTION" disabled={busy||loading} onPress={()=>setConfirm('correctPrize')}/>}
  </View> : null}
  {data?.phase==='pending' ? <View style={s.card}>
   <Text style={s.heading}>Not open yet</Text>
   <Text style={s.note}>Participation will open only after the sponsor and applicable authorization are confirmed.</Text>
  </View> : null}
  {data?.phase==='open'&&!data.joined&&data.eligible&&!notice?.applied ? <Button label="JOIN FREE GIVEAWAY" disabled={busy||loading}
   onPress={()=>void run('join_my_mzb_anniversary_2027_v1')}/> : null}
  {data?.phase==='open'&&!data.eligible&&!withdrawn ? <Text style={s.note}>An active eligible BUKLOD member account is required. System Admin cannot participate.</Text> : null}
  {data?.joined&&!withdrawn ? <View style={s.card}>
   <Text style={s.heading}>My valid slots · {data.total_slots}</Text>
   <Text style={s.note}>Numbers are automatically issued from eligible existing activity credits. Invalidated credits are excluded; numbers are not reassigned.</Text>
   <View style={s.slots}>{data.slots.map(n=><View key={n} style={s.slot}><Text style={s.heading}>#{slotNumber(n)}</Text></View>)}</View>
   {!data.slots.length ? <Text style={s.note}>Complete an eligible activity to receive a slot.</Text> : null}
   {data.next_before_slot ? <Button label="SHOW MORE SLOTS" disabled={loading||busy} onPress={()=>void refresh(data.next_before_slot ?? undefined)}/> : null}
  </View> : null}
  {data?.phase==='closed' ? <Text style={s.heading}>Entries closed. Awaiting the official draw.</Text> : null}
  {data?.phase==='drawn'&&data.winner ? <View style={s.card}>
   <Text style={s.heading}>Official winner</Text>
   <Text style={s.heading}>{data.winner.display_name} · Slot #{slotNumber(data.winner.slot)}</Text>
   <Text style={s.note}>{data.winner.eligible_count} eligible slots in the frozen draw pool. Draw seed: {data.winner.draw_seed}.</Text>
   <Text style={s.note}>Pool SHA-256: {data.winner.pool_sha256}</Text>
   {data.is_winner ? <Text style={s.heading}>{data.claimed?'Your claim was submitted.':'Congratulations! Claim your smartphone.'}</Text> : null}
   {data.is_winner&&!data.claimed ? <>
    <Text style={s.note}>Your delivery details are collected only for prize shipment and accessible to the System Admin for fulfillment. Never pay a claim fee.</Text>
    <Field label="Recipient name" value={name} onChangeText={setName} maxLength={120}/>
    <Field label="Contact number" value={phone} onChangeText={setPhone} maxLength={20} phone/>
    <Field label="Complete delivery address" value={address} onChangeText={setAddress} maxLength={500} multiline/>
    {confirm==='claim' ? <>
     <Text style={s.note}>Confirm your details are correct. A submitted claim is recorded once.</Text>
     <Button label="CONFIRM DELIVERY DETAILS" disabled={!canClaim||busy} onPress={()=>void run('claim_my_mzb_anniversary_2027_v1',{p_name:name,p_phone:phone,p_address:address})}/>
     <Button label="CANCEL" onPress={()=>setConfirm(null)} disabled={busy}/>
    </> : <Button label="CLAIM SMARTPHONE" disabled={!canClaim||busy} onPress={()=>setConfirm('claim')}/>}
   </> : null}
  </View> : null}
  {admin&&data?.phase==='pending' ? <View style={s.card}>
   <Text style={s.heading}>System Admin · Activate</Text>
   <Text style={s.note}>Enter the confirmed sponsor, exact phone prize and public permit or documented regulatory clearance reference. Only enter the qualification start covered by that authorization; provisional participation is not active.</Text>
   <Field label="Confirmed sponsor" value={sponsor} onChangeText={setSponsor} maxLength={120}/>
   <Field label="Exact smartphone prize" value={prize} onChangeText={setPrize} maxLength={180}/>
   <Field label="Public permit / clearance reference (not private documents)" value={authorization} onChangeText={setAuthorization} maxLength={240}/>
   <Field label="Authorized qualification start (YYYY-MM-DD)" value={start} onChangeText={setStart} maxLength={10}/>
   {confirm==='activate' ? <>
    <Text style={s.note}>Confirm you verified sponsorship, the applicable permit/clearance and the authorized start date. This fixes the campaign mechanics.</Text>
    <Button label="CONFIRM ACTIVATE" disabled={!canActivate||busy} onPress={()=>void run('admin_activate_mzb_anniversary_2027_v1',{p_sponsor:sponsor,p_prize:prize,p_authorization_reference:authorization,p_qualification_start:start})}/>
    <Button label="CANCEL" onPress={()=>setConfirm(null)} disabled={busy}/>
   </> : <Button label="ACTIVATE GIVEAWAY" disabled={!canActivate||busy} onPress={()=>setConfirm('activate')}/>}
  </View> : null}
  {admin&&data?.phase==='closed' ? <View style={s.card}>
   <Text style={s.heading}>System Admin · Grand Draw</Text>
   <Text style={s.note}>The server freezes all valid slots and randomly selects one winner. Official notification and the result are committed together. The draw cannot be repeated.</Text>
   {confirm==='draw' ? <>
    <Button label="CONFIRM OFFICIAL DRAW" disabled={busy} onPress={()=>void run('admin_draw_mzb_anniversary_2027_v1')}/>
    <Button label="CANCEL" onPress={()=>setConfirm(null)} disabled={busy}/>
   </> : <Button label="DRAW AND ANNOUNCE WINNER" disabled={busy} onPress={()=>setConfirm('draw')}/>}
  </View> : null}
  {admin&&data?.phase==='drawn' ? <View style={s.card}>
   <Text style={s.heading}>System Admin · Fulfillment</Text>
   <Button label="LOAD PRIVATE DELIVERY DETAILS" disabled={busy} onPress={()=>void run('admin_get_mzb_anniversary_2027_claim_v1',{},true)}/>
   {privateDelivery ? privateDelivery.claimed_at ? <>
    <Text style={s.note}>{privateDelivery.name}</Text><Text style={s.note}>{privateDelivery.phone}</Text><Text style={s.note}>{privateDelivery.address}</Text>
   </> : <Text style={s.note}>Waiting for winner's delivery details.</Text> : null}
  </View> : null}
 </ScrollView>;
}
const s=StyleSheet.create({
 page:{padding:15,paddingBottom:55,gap:12,width:'100%',maxWidth:750,alignSelf:'center'},
 hero:{backgroundColor:'#174D38',padding:20,borderRadius:15,gap:7},
 title:{fontSize:20,fontWeight:'900',color:'#FFDEA1',textAlign:'center'},
 prize:{marginTop:5,padding:12,gap:4,borderRadius:10,backgroundColor:'#103C2C'},
 model:{fontSize:21,lineHeight:27,fontWeight:'800',color:'#FFDEA1',textAlign:'center'},
 heroText:{fontSize:14,lineHeight:20,color:'#F4F8F3',textAlign:'center'},
 card:{backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#D1E4D6',padding:14,borderRadius:13,gap:10},
 heading:{color:'#163F2A',fontSize:15,fontWeight:'800'},note:{color:'#3A5545',fontSize:13,lineHeight:19},
 error:{color:'#9B2020',fontSize:13,lineHeight:19},
 slots:{flexDirection:'row',flexWrap:'wrap',gap:7},slot:{backgroundColor:'#EDF5EE',padding:9,borderRadius:8},
 input:{color:'#163F2A',backgroundColor:'#F6F8F6',borderWidth:1,borderColor:'#B8D1BE',borderRadius:8,padding:10,minHeight:44},
 button:{backgroundColor:'#176842',minHeight:44,padding:12,borderRadius:10,justifyContent:'center',alignItems:'center'},
 buttonText:{color:'#FFFFFF',fontSize:12,fontWeight:'800',textAlign:'center'},disabled:{opacity:0.5},
});

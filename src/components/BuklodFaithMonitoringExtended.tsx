import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { isSameSignedInAccount } from '@/lib/buklodFaithOfflineWarmup';
import { accomplishmentCount, accomplishmentTotal, fetchFaithPeriodReport, todayInManila, type FaithPeriodResult } from '@/lib/buklodScopeFaithPeriodReport';
import { scopeRouteParams } from '@/lib/buklodScopeManage';
import type { BuklodScope } from '@/lib/buklodScope';

type Props = { scope: BuklodScope; leadership: boolean };
type Reading = { status: 'loading' | 'unavailable' | 'ready'; value: number | null };
const initial: Reading = {status:'loading',value:null};
function valueLabel(state: Reading): string {
  return state.status === 'loading' ? 'Loading…' : state.value === null ? 'Not available' : String(state.value);
}
function LinkRow({title, onPress}:{title:string;onPress:()=>void}) {
  return <Pressable style={styles.link} accessibilityRole="button" onPress={onPress}>
    <Text style={styles.linkText}>{title}</Text><MaterialCommunityIcons name="chevron-right" size={18} color="#17653A"/>
  </Pressable>;
}
function Metric({label,value}:{label:string;value:string}) {
  return <View style={styles.metric}><Text style={styles.description}>{label}</Text><Text style={styles.value}>{value}</Text></View>;
}
export default function BuklodFaithMonitoringExtended(props: Props) {
  const {user}=useAuth();
  if (!user?.id || !props.scope.show_faith_content) return null;
  // Remount on account/scope/leadership changes; never render prior account data.
  return <ExtendedSession key={user.id+':'+props.scope.scope_id+':'+props.leadership} {...props} userId={user.id}/>;
}
function ExtendedSession({scope, leadership, userId}:Props & {userId:string}) {
  const [report,setReport]=useState<FaithPeriodResult|null>(null);
  const [reportBusy,setReportBusy]=useState(leadership);
  const [notebook,setNotebook]=useState<Reading>(initial);
  const [retry,setRetry]=useState(0);
  const scopeId=scope.scope_id;
  const canOpenResearch=scope.scope_type==='CLUSTER' && process.env.EXPO_PUBLIC_SALIKSIK_ENABLED==='true';
  useFocusEffect(useCallback(()=>{
    let current=true;
    setReport(null);setReportBusy(leadership);setNotebook(initial);
    const loadNotebook=async()=>{
      try {
        if(!await isSameSignedInAccount(userId)) return;
        // Count only the signed-in user's rows; never read journal titles, bodies or other members.
        const result=await (supabase as any).from('buklod_my_journey').select('id',{count:'exact',head:true}).eq('user_id',userId);
        if(current && await isSameSignedInAccount(userId) && current){
          const count=result.error ? null : accomplishmentCount(result.count);
          setNotebook({status:count===null?'unavailable':'ready',value:count});
        }
      } catch {if(current)setNotebook({status:'unavailable',value:null});}
    };
    const loadReport=async()=>{
      try {
        if(!await isSameSignedInAccount(userId)) return;
        // Existing canonical, leadership-authorized exact-scope RPC; no notebook data.
        const data=await fetchFaithPeriodReport(scopeId,'week',todayInManila());
        if(current && await isSameSignedInAccount(userId) && current && data.scope_id===scopeId) setReport(data);
      } catch { /* Keep unavailable distinct from zero. */ }
      finally {if(current)setReportBusy(false);}
    };
    void loadNotebook();
    if(leadership) void loadReport();
    return ()=>{current=false;};
  },[scopeId,userId,leadership,retry]));
  const total=report?accomplishmentTotal(report.members,'saliksik_completed_count'):null;
  const participating=total===null?null:report!.members.filter(m=>(m.saliksik_completed_count??0)>0).length;
  const metric=(v:number|null)=>reportBusy?'Loading…':v===null?'Not available':String(v);
  const openReport=()=>router.push({pathname:'/scope/faith-monitoring/report',params:scopeRouteParams(scopeId)} as any);
  const openTracker=()=>router.push({pathname:'/scope/action-tracker',params:{scopeId,sourceKind:'faith'}} as any);
  return <View style={styles.wrap}>
    <View style={styles.card}>
      <Text style={styles.title}>SALIKSIK</Text>
      <Text style={styles.description}>Research and verified investigation progress</Text>
      {leadership ? <>
        <Text style={styles.description}>This week · Philippine time{report ? ' · '+report.start_date+' to '+report.as_of_date : ''}</Text>
        {reportBusy ? <ActivityIndicator color="#17653A"/> : null}
        <Metric label="Verified investigations" value={metric(total)}/>
        <Metric label="Members with verified investigations" value={metric(participating)}/>
        {!reportBusy && total===null ? <Text style={styles.description}>Verified reporting is unavailable for this scope or backend. No missing records are counted as zero.</Text> : null}
        <LinkRow title="View named progress and weekly/monthly reports" onPress={openReport}/>
      </> : <Text style={styles.description}>Named monitoring is restricted to authorized workspace leadership.</Text>}
      {canOpenResearch ? <LinkRow title="Open SALIKSIK research" onPress={()=>router.push({pathname:'/scope/saliksik',params:{scopeId}} as any)}/> : null}
    </View>
    <View style={styles.card}>
      <Text style={styles.title}>My Journey · Personal Notebook</Text>
      <Text style={styles.description}>Your private lifetime journal, reflections and activity history. Not a mandatory compliance activity.</Text>
      <Metric label="Your saved entries (all time)" value={valueLabel(notebook)}/>
      <LinkRow title="Open my private notebook" onPress={()=>router.push('/profile/my-journey' as any)}/>
      {leadership ? <LinkRow title="View official member accomplishments (not private journals)" onPress={openReport}/> : null}
    </View>
    {leadership ? <View style={styles.card}>
      <Text style={styles.title}>Individual Follow-up & Action Tracker</Text>
      <Text style={styles.description}>Review verified missing daily activities, assign tasks in authorized workspaces, send eligible private reminders and reconcile accomplishments.</Text>
      <LinkRow title="Open follow-up, bulk reminders and tasks" onPress={openTracker}/>
      <LinkRow title="Consolidated faith report and CSV" onPress={openReport}/>
    </View> : null}
    {notebook.status==='unavailable'||(leadership&&!reportBusy&&total===null) ? <LinkRow title="Retry unavailable monitoring data" onPress={()=>setRetry(n=>n+1)}/> : null}
  </View>;
}
const styles=StyleSheet.create({
 wrap:{gap:10},card:{borderRadius:14,borderWidth:1,borderColor:'#E8EFEA',backgroundColor:'#F8FAF9',padding:12,gap:8},
 title:{fontSize:14,fontWeight:'900',color:'#173B2F'},description:{fontSize:12,lineHeight:17,color:'#52665B',flexShrink:1},
 metric:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,minHeight:32},
 value:{fontSize:12,fontWeight:'800',color:'#173B2F'},
 link:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,borderRadius:10,borderWidth:1,borderColor:'#DCE5E0',backgroundColor:'#FFFFFF',paddingHorizontal:10,paddingVertical:8},
 linkText:{fontSize:12,fontWeight:'800',color:'#17653A',flex:1},
});

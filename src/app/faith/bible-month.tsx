import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { BuklodNetworkNotice, useReconnectRead } from '@/components/BuklodNetworkNotice';
import { NO_NETWORK, requestFailureMessage } from '@/lib/buklodNetworkQuality';

type Standing = { place: number; display_name: string; total_bp: number };
type Award = { award_code: string; award_label: string; display_name: string; amount_centavos: number; score: number };
type Snapshot = {
  phase: 'upcoming' | 'open' | 'awaiting_announcement' | 'published';
  leaderboard: Standing[]; awards: Award[];
  my_rank?: number; my_bp?: number; my_prize_centavos: number;
};
type Budget = { id: string; status: string; remaining_centavos: number; source_reference: string };
type Funding = { enabled: boolean; economics_enabled: boolean; withdrawals_enabled: boolean; budgets: Budget[] };
const php = (cents: number) => '₱' + (cents / 100).toLocaleString('en-PH');
const prizes = [
  'Champion ₱1,000 · Second ₱700 · Third ₱400',
  '₱200 consolation awards each: Faithful Bible Reader, SALIKSIK, Word, ABAKA, BUKLOD Lesson',
];

function Button({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={[s.button, disabled && s.disabled]}>
    <Text style={s.buttonText}>{label}</Text>
  </Pressable>;
}
export default function BibleMonth2027() {
  const { user, hasRole } = useAuth();
  const uid = user?.id;
  const admin = hasRole('system_admin');
  const sequence = useRef(0);
  const publishing = useRef(false);
  const [loaded, setLoaded] = useState<{ owner: string; snapshot: Snapshot } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [funding, setFunding] = useState<{ owner: string; value: Funding } | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const data = loaded && loaded.owner === uid ? loaded.snapshot : null;
  const fund = funding && funding.owner === uid && admin ? funding.value : null;

  const read = useCallback(async (offline: boolean): Promise<'offline' | void> => {
    const request = ++sequence.current;
    if (!uid) { setLoading(false); return; }
    if (offline) {
      setLoading(false); setError(NO_NETWORK);
      setFunding(null); setSelected('');
      return 'offline';
    }
    setLoading(true); setError('');
    try {
      const { data: response, error: err } = await (supabase as any).rpc('get_my_buklod_bible_month_2027_v1');
      if (err) throw err;
      if (request !== sequence.current) return;
      if (!response || !Array.isArray(response.leaderboard) || !Array.isArray(response.awards)) throw new Error('Invalid event response.');
      setLoaded({ owner: uid, snapshot: response as Snapshot });
    } catch (e) {
      if (request === sequence.current) {
        const message = requestFailureMessage(e, 'Event unavailable. Please retry.');
        setError(message);
        setFunding(null); setSelected('');
        if (message === NO_NETWORK) return 'offline';
        setLoaded(null);
      }
    } finally { if (request === sequence.current) setLoading(false); }
  }, [uid]);
  const refresh = useReconnectRead(uid, loading || busy, read);
  useFocusEffect(useCallback(() => {
    setFunding(null); setSelected('');
    void refresh();
    return () => { sequence.current += 1; };
  }, [refresh]));

  const loadFunding = async () => {
    if (!admin || !uid || publishing.current) return;
    const request = sequence.current;
    publishing.current = true; setBusy(true); setError('');
    try {
      const { data: result, error: err } = await (supabase as any).rpc('admin_get_buklod_pf_reward_funding_v1');
      if (err) throw err;
      if (request === sequence.current) {
        setFunding({ owner: uid, value: result as Funding });
        setSelected('');
      }
    } catch (e) { if (request === sequence.current) setError(requestFailureMessage(e, 'Funding unavailable.')); }
    finally { publishing.current = false; setBusy(false); }
  };
  const total = (data?.awards ?? []).reduce((sum, a) => sum + a.amount_centavos, 0);
  const eligibleBudgets = (fund?.budgets ?? []).filter(b => b.status === 'VERIFIED_BY_ADMIN' && b.remaining_centavos >= total);
  const publish = () => {
    if (!admin || !uid || data?.phase !== 'awaiting_announcement' || publishing.current
      || !fund?.enabled || !fund.economics_enabled || !fund.withdrawals_enabled
      || !eligibleBudgets.some(b => b.id === selected)) return;
    Alert.alert('Announce official winners?', 'This will atomically credit the selected verified funding to winners using the existing BUKLOD wallet. It will not send a GCash payment automatically.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Announce', onPress: () => {
        if (publishing.current) return;
        publishing.current = true; setBusy(true); setError('');
        const request = sequence.current;
        void (async () => {
          try {
            const { error: err } = await (supabase as any).rpc('admin_publish_buklod_bible_month_2027_v1', { p_budget_id: selected });
            if (err) throw err;
            if (request === sequence.current) await refresh();
          } catch (e) { if (request === sequence.current) setError(requestFailureMessage(e, 'Announcement unavailable.')); }
          finally { publishing.current = false; setBusy(false); }
        })();
      } },
    ]);
  };
  return <ScrollView style={{ backgroundColor: '#F3F8F4' }} contentContainerStyle={s.page}>
    <Pressable accessibilityRole="button" onPress={() => router.back()}><Text style={s.heading}>‹ Back</Text></Pressable>
    <View style={s.hero}>
      <Text style={s.title}>BUKLOD BIBLE MONTH 2027</Text>
      <Text style={s.heroText}>Know the Word. Live the Word.</Text>
      <Text style={s.heroText}>January 1–31 · Planned ₱3,100 total prize pool</Text>
    </View>
    <View style={s.card}>
      <Text style={s.heading}>Prizes</Text>
      {prizes.map(p => <Text key={p} style={s.note}>{p}</Text>)}
      <Text style={s.note}>Cash awards require verified funding and official finalization.</Text>
      <Text style={s.note}>No registration. Earn existing verified BP in Daily Bible Reading, Word, ABAKA, BUKLOD Lessons and SALIKSIK. Other points do not count. Earned BP count whether claimed or pending claim.</Text>
      <Text style={s.note}>Overall: total BP, active days, earliest last qualifying credit. Reader and Word: active days, then BP. Other consolation awards: category BP. A category without eligible points has no winner.</Text>
    </View>
    {!uid ? <Text style={s.note}>Sign in to see rankings.</Text> : null}
    {loading ? <ActivityIndicator color="#1D6842" /> : null}
    {error === NO_NETWORK ? <BuklodNetworkNotice /> : error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
    {uid ? <Button label="REFRESH STANDINGS" disabled={loading || busy} onPress={() => void refresh()} /> : null}
    {data ? <>
      <View style={s.card}>
        <Text style={s.heading}>{data.phase === 'published' ? 'Final standings' : 'January standings'}</Text>
        {data.phase === 'upcoming' ? <Text style={s.note}>The challenge begins January 1 (Philippine time).</Text> : null}
        {data.phase === 'awaiting_announcement' ? <Text style={s.note}>The challenge has ended. Awaiting official announcement.</Text> : null}
        {data.phase !== 'published' ? <Text style={s.note}>Your score: {data.my_bp ?? 0} BP{data.my_rank ? ' · Rank #' + data.my_rank : ''}</Text> : null}
        {data.leaderboard.map(row => <View key={row.place} style={s.row}>
          <Text style={s.heading}>#{row.place} · {row.display_name}</Text>
          <Text style={s.note}>{row.total_bp} BP</Text>
        </View>)}
        {!data.leaderboard.length ? <Text style={s.note}>No qualifying results yet.</Text> : null}
      </View>
      {data.phase === 'published' ? <View style={s.card}>
        <Text style={s.heading}>Official winners</Text>
        {data.awards.map(a => <View key={a.award_code} style={s.row}>
          <Text style={s.heading}>{a.award_label} · {a.display_name}</Text><Text style={s.note}>{php(a.amount_centavos)}</Text>
        </View>)}
        {data.my_prize_centavos > 0 ? <>
          <Text style={s.heading}>Congratulations! Your awarded prize: {php(data.my_prize_centavos)}</Text>
          <Button label="CLAIM PRIZE VIA GCASH" onPress={() => router.push('/bayanihan/payout-profile' as any)} />
          <Text style={s.note}>Use your existing GCash payout profile and request your available cash balance. If already requested or paid, check the existing withdrawal history. No second prize credit is created.</Text>
        </> : null}
      </View> : null}
      {admin && data.phase === 'awaiting_announcement' ? <View style={s.card}>
        <Text style={s.heading}>System Admin · Finalize winners</Text>
        {data.awards.map(a => <View key={a.award_code} style={s.row}>
          <Text style={s.note}>{a.award_label} · {a.display_name}</Text><Text style={s.heading}>{php(a.amount_centavos)}</Text>
        </View>)}
        <Text style={s.note}>Proposed prizes: {php(total)}. Vacant categories are not paid. Use verified external funding only; publication credits all prizes once. Existing withdrawal minimum and payout gates apply.</Text>
        <Button label="OPEN EXISTING FUNDED REWARDS" onPress={() => router.push('/admin/funded-rewards' as any)} />
        <Button label="LOAD VERIFIED FUNDING" disabled={busy} onPress={() => void loadFunding()} />
        {fund ? <>
          <Text style={s.note}>Funded rewards: {fund.enabled ? 'ON' : 'OFF'} · Economics: {fund.economics_enabled ? 'ON' : 'OFF'} · Withdrawals: {fund.withdrawals_enabled ? 'ON' : 'OFF'}</Text>
          {!eligibleBudgets.length ? <Text style={s.error}>No sufficient verified funding budget.</Text> : null}
          {eligibleBudgets.map(b => <Button key={b.id} label={(selected === b.id ? '✓ ' : '') + b.source_reference + ' · ' + php(b.remaining_centavos)} onPress={() => setSelected(b.id)} disabled={busy} />)}
          <Button label="ANNOUNCE WINNERS & CREDIT PRIZES" onPress={publish} disabled={busy || !selected || !fund.enabled || !fund.economics_enabled || !fund.withdrawals_enabled} />
        </> : null}
      </View> : null}
    </> : null}
  </ScrollView>;
}
const s = StyleSheet.create({
  page: { padding: 15, paddingBottom: 55, gap: 12, width: '100%', maxWidth: 750, alignSelf: 'center' },
  hero: { backgroundColor: '#174D38', padding: 20, borderRadius: 15, gap: 6 },
  title: { fontSize: 20, fontWeight: '900', color: '#FFDEA1', textAlign: 'center' },
  heroText: { fontSize: 13, color: '#F4F8F3', textAlign: 'center' },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D1E4D6', padding: 14, borderRadius: 13, gap: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  heading: { color: '#163F2A', fontSize: 15, fontWeight: '800' },
  note: { color: '#3A5545', fontSize: 13, lineHeight: 19 },
  error: { color: '#9B2020', fontSize: 13, lineHeight: 19 },
  button: { backgroundColor: '#176842', minHeight: 44, padding: 12, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  disabled: { opacity: 0.5 },
});

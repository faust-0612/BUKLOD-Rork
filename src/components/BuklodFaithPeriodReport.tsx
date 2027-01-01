import { NO_NETWORK, requestFailureMessage } from '@/lib/buklodNetworkQuality';
import { BuklodNetworkNotice } from './BuklodNetworkNotice';
import {useBuklodTheme} from '@/providers/BuklodThemeProvider';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';

import {
  ACCOMPLISHMENT_METRICS, accomplishmentTotal, displayAccomplishment, faithPeriodToCsvRows, fetchFaithPeriodReport, percentage, shiftFaithPeriodAnchor, todayInManila,
  type FaithPeriod, type FaithPeriodMember, type FaithPeriodResult,
} from '@/lib/buklodScopeFaithPeriodReport';
import { shareCsv } from '@/lib/reports/export';

import {isGenesisPreviewBuild} from '@/features/season2/genesis/genesisContract';
const GENESIS_REPORT=isGenesisPreviewBuild();

const PAGE_SIZE = 40;
type Props = { scopeId: string; scopeName: string };

function prettyDate(date: string): string {
  const value = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(value.getTime()) ? date : value.toLocaleDateString('en-PH', {
    timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
  });
}

function Metric({ label, value }: { label: string; value: string }) {
  const {styles}=useReportStyles();
  return <View style={styles.metric}>
    <Text style={styles.metricValue}>{value}</Text>
    <Text style={styles.metricLabel}>{label}</Text>
  </View>;
}

function MemberRow({ member, expected, start, through, scheduled, duplicateName }: { member: FaithPeriodMember; expected: number; start: string; through: string; scheduled: boolean; duplicateName: boolean }) {
  const {styles,GREEN}=useReportStyles();
  const [expanded, setExpanded] = useState(false);
  const dates = useMemo(() => {
    if (!scheduled || !member.devotion_dates) return [];
    const byDate = new Map(member.devotion_dates.map(d => [d.scheduled_date, d]));
    return Array.from({ length: expected }, (_, i) => {
      const day = new Date(`${start}T12:00:00Z`); day.setUTCDate(day.getUTCDate() + i);
      const date = day.toISOString().slice(0, 10);
      return { date, record: byDate.get(date) };
    }).filter(d => d.date <= through);
  }, [scheduled, member.devotion_dates, expected, start, through]);
  return <Pressable style={styles.member} accessibilityRole="button"
    accessibilityLabel={`View ${member.member_name} weekly or monthly progress`}
    accessibilityState={{ expanded }} onPress={() => setExpanded((current) => !current)}>
    <View style={styles.memberHead}>
      <View style={styles.avatar}><Text style={styles.initial}>{member.member_name.charAt(0).toUpperCase() || '?'}</Text></View>
      <View style={styles.memberTitle}>
        <Text style={styles.memberName}>{member.member_name}</Text>
        {duplicateName && <Text style={styles.memberSubtitle}>Same name · Account …{member.user_id.slice(-8)}</Text>}
        <Text style={styles.memberSubtitle}>Reading {member.reading_approved_days}/{expected} · Devotion {member.devotion_completed_days}/{expected} {scheduled ? 'scheduled' : 'activity days'}</Text>
      </View>
      <MaterialCommunityIcons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={GREEN} />
    </View>
    <View style={styles.memberMetrics}>
      <Text style={styles.memberRate}>Reading {percentage(member.reading_approved_days, expected)}%</Text>
      <Text style={styles.memberRate}>Devotion {percentage(member.devotion_completed_days, expected)}%</Text>
      <Text style={styles.memberRate}>BUKLOD Lessons {member.lesson_approved_count}</Text>
      <Text style={styles.memberRate}>SALIKSIK {displayAccomplishment(member.saliksik_completed_count)}</Text>
    </View>
    {expanded ? <View style={styles.details}>
      <Text style={styles.detail}>Account reference: …{member.user_id.slice(-8)}</Text>
      <Text style={styles.detail}>Daily Reading: {member.reading_submitted_days} submitted days, {member.reading_approved_days} approved, {member.reading_revision_days} need revision</Text>
      <Text style={styles.detail}>Devotion: {member.devotion_submitted_days} submitted {scheduled ? 'scheduled dates' : 'activity days'}, {member.devotion_completed_days} completed, {member.devotion_revision_days} need revision</Text>
      <Text style={styles.detail}>Actual completion days: {displayAccomplishment(member.devotion_actual_completion_days)}</Text>
      {dates.map(({date,record}) => <Text key={date} style={styles.detail}>{prettyDate(date)}: {record?.status ?? 'No verified record'}{record?.completion_dates.length ? ` · completed ${record.completion_dates.map(prettyDate).join(', ')}` : ''}</Text>)}
      <Text style={styles.detail}>BUKLOD Lessons: {member.lesson_approved_count} approved, {member.lesson_pending_count} pending this period</Text>
      {ACCOMPLISHMENT_METRICS.map(([key, label]) => <Text key={key} style={styles.detail}>{label}: {displayAccomplishment(member[key])}</Text>)}
      {member.lesson_stages.map((stage) => <Text key={stage.stage_code} style={styles.stage}>
        BUKLOD {stage.stage_code}: {stage.approved_count} approved lesson{stage.approved_count === 1 ? '' : 's'}
      </Text>)}
      <Text style={styles.explain}>Scheduled coverage, actual completion dates and distinct accomplishments are separate. Word and Daily Devotion share the same records. Repeated submissions do not increase counts.</Text>
    </View> : null}
  </Pressable>;
}

export default function BuklodFaithPeriodReport({ scopeId, scopeName }: Props) {
  const {styles,GREEN,light}=useReportStyles();
  const [period, setPeriod] = useState<FaithPeriod>('week');
  const [anchor, setAnchor] = useState(todayInManila);
  const [report, setReport] = useState<FaithPeriodResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [exporting, setExporting] = useState(false);
  const [retry, setRetry] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setReport(null); // Never show the prior workspace/period under a new selection.
    setLoading(true);
    setError(null);
    void fetchFaithPeriodReport(scopeId, period, anchor).then((result) => {
      if (active) { setReport(result); setError(null); }
    }).catch((e: unknown) => {
      if (active) setError(requestFailureMessage(e, 'Could not load period report.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [scopeId, period, anchor, retry]));

  const activeReport = report?.scope_id === scopeId && report.period === period ? report : null;
  const today = todayInManila();
  const earliest = shiftFaithPeriodAnchor(today, 'week', -52);
  const previous = shiftFaithPeriodAnchor(anchor, period, -1);
  const next = shiftFaithPeriodAnchor(anchor, period, 1);
  const canPrevious = previous >= earliest;
  const canNext = next <= today;

  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const member of activeReport?.members ?? []) {
      const name = member.member_name.trim().toLocaleLowerCase();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return counts;
  }, [activeReport]);
  const filtered = useMemo(() => (activeReport?.members ?? []).filter((member) => {
    const query = search.trim().toLocaleLowerCase();
    return member.member_name.toLocaleLowerCase().includes(query)
      || member.user_id.slice(-8).toLocaleLowerCase().includes(query);
  }), [activeReport, search]);

  const exportNamed = async () => {
    if (!activeReport || exporting) return;
    setExporting(true);
    try {
      const safeName = scopeName.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'scope';
      await shareCsv(`faith-${period}-named-${safeName}-${activeReport.start_date}.csv`,
        faithPeriodToCsvRows(activeReport));
    } catch (e: unknown) {
      Alert.alert('Export', String((e as Error)?.message ?? 'Could not export member report.'));
    } finally { setExporting(false); }
  };

  const setKind = (value: FaithPeriod) => {
    setPeriod(value);
    setAnchor(todayInManila());
    setVisibleCount(PAGE_SIZE);
  };

  const totals = activeReport?.totals;
  const possibleDays = (totals?.active_members ?? 0) * (activeReport?.expected_days ?? 0);
  const belowTarget = activeReport?.members.filter((m) =>
    m.reading_approved_days < activeReport.expected_days
    || m.devotion_completed_days < activeReport.expected_days).length ?? 0;

  return <View style={styles.card}>
    <View style={styles.head}>
      <View style={styles.headCopy}>
        <Text style={styles.title}>OVERALL FAITH REPORT</Text>
        <Text style={styles.subtitle}>Weekly and monthly · name-specific member progress</Text>
      </View>
      <Pressable style={[styles.export, (!activeReport || exporting) && styles.disabled]}
        disabled={!activeReport || exporting} accessibilityRole="button"
        accessibilityLabel="Export named weekly or monthly report"
        onPress={() => void exportNamed()}>
        <MaterialCommunityIcons name="file-export-outline" size={17} color={GREEN} />
        <Text style={styles.exportText}>{exporting ? 'Exporting' : 'CSV'}</Text>
      </Pressable>
    </View>

    <View style={styles.switch}>
      {(['week', 'month'] as FaithPeriod[]).map((value) => <Pressable key={value}
        accessibilityRole="button" accessibilityState={{ selected: period === value }}
        onPress={() => setKind(value)} style={[styles.switchButton, period === value && styles.selected]}>
        <Text style={[styles.switchLabel, period === value && styles.selectedLabel]}>
          {value === 'week' ? 'Weekly' : 'Monthly'}
        </Text>
      </Pressable>)}
    </View>

    <View style={styles.range}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous report period"
        disabled={!canPrevious} onPress={() => { setAnchor(previous); setVisibleCount(PAGE_SIZE); }}
        style={[styles.arrow, !canPrevious && styles.disabled]}>
        <MaterialCommunityIcons name="chevron-left" size={22} color={GREEN} />
      </Pressable>
      <View style={styles.rangeText}>
        <Text style={styles.rangeTitle}>{activeReport
          ? `${prettyDate(activeReport.start_date)} – ${prettyDate(activeReport.end_date)}`
          : period === 'week' ? 'Weekly monitoring' : 'Monthly monitoring'}</Text>
        <Text style={styles.rangeSub}>{activeReport
          ? `As of ${prettyDate(activeReport.as_of_date)} · ${activeReport.expected_days} elapsed day(s)`
          : 'Philippine time'}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Next report period"
        disabled={!canNext} onPress={() => { setAnchor(next); setVisibleCount(PAGE_SIZE); }}
        style={[styles.arrow, !canNext && styles.disabled]}>
        <MaterialCommunityIcons name="chevron-right" size={22} color={GREEN} />
      </Pressable>
    </View>

    {loading ? <View style={styles.center}><ActivityIndicator color={GREEN} /><Text style={styles.helper}>Loading this period…</Text></View> : null}
    {error === NO_NETWORK ? <BuklodNetworkNotice retry={() => setRetry(n => n+1)} /> : error ? <View style={styles.errorBox}>
      <Text style={styles.errorText}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={() => setRetry((n) => n + 1)}>
        <Text style={styles.retryText}>Retry report</Text>
      </Pressable>
    </View> : null}

    {activeReport && totals ? <>
      <View style={styles.grid}>
        <Metric label="Active members" value={String(totals.active_members)} />
        <Metric label="Members with activity" value={String(totals.members_with_activity)} />
        <Metric label="Reading approval" value={`${percentage(totals.reading_approved_days, possibleDays)}%`} />
        <Metric label="Devotion completion" value={`${percentage(totals.devotion_completed_days, possibleDays)}%`} />
        <Metric label="Approved lessons" value={String(totals.lesson_approved_count)} />
        <Metric label="Below daily target to date" value={String(belowTarget)} />
        {ACCOMPLISHMENT_METRICS.filter(([key]) => key !== 'mentees_reached_count').map(([key, label]) => <Metric key={key} label={label} value={displayAccomplishment(accomplishmentTotal(activeReport.members, key))} />)}
      </View>
      <Text style={styles.context}>
        Reading and Devotion rates use {activeReport.expected_days} elapsed days × {totals.active_members} members. {activeReport.devotion_date_basis === 'scheduled' ? 'Devotion uses scheduled publication dates, including late approved completions.' : 'Legacy devotion activity-day calculation; scheduled coverage is unavailable.'} Reading and devotion reflect canonical member activities across active scopes. ABAKA, KL and personal Bible count member accomplishments during membership; mentoring counts approved shared-scope sessions. Mentor and mentee totals are separate, not additive. Unavailable sources are not counted as zero.
      </Text>
      <Text style={styles.sectionTitle}>INDIVIDUAL MEMBER REPORT</Text>
      <TextInput style={styles.search} placeholder="Search name or account reference" placeholderTextColor={GENESIS_REPORT ? (light?"#516179":"#B6C6E1") : "#738679"}
        value={search} onChangeText={(value) => { setSearch(value); setVisibleCount(PAGE_SIZE); }}
        autoCapitalize="none" accessibilityLabel="Search report member by name" />
      <Text style={styles.count}>{filtered.length} of {activeReport.members.length} member(s)</Text>
      {filtered.length === 0 ? <Text style={styles.helper}>No member matches this search.</Text> : null}
      {filtered.slice(0, visibleCount).map((member) =>
        <MemberRow key={member.user_id} member={member} expected={activeReport.expected_days} start={activeReport.start_date} through={activeReport.as_of_date} scheduled={activeReport.devotion_date_basis === 'scheduled'} duplicateName={(nameCounts.get(member.member_name.trim().toLocaleLowerCase()) ?? 0) > 1} />)}
      {filtered.length > visibleCount ? <Pressable style={styles.more} accessibilityRole="button"
        onPress={() => setVisibleCount((n) => n + PAGE_SIZE)}>
        <Text style={styles.moreLabel}>Show more ({filtered.length - visibleCount} remaining)</Text>
      </Pressable> : null}
      <Text style={styles.footer}>The report is private to authorized workspace leadership. No devotional answers or personal reflections are included in CSV.</Text>
    </> : null}
  </View>;
}

function useReportStyles(){
 const {paletteId}=useBuklodTheme();
 const light=GENESIS_REPORT&&paletteId==='cloudWhite';
 const GREEN=GENESIS_REPORT?(light?'#16665F':'#65D8CC'):'#17653A';
 const styles=useMemo(()=>createStyles(light,GREEN),[light,GREEN]);
 return {styles,GREEN,light};
}
const createStyles=(light:boolean,GREEN:string)=>StyleSheet.create({
  card: { backgroundColor: GENESIS_REPORT ? (light?'rgba(255,254,250,.86)':'rgba(16,30,60,.86)') : '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: (GENESIS_REPORT ? (light?'rgba(117,141,165,.65)':'rgba(243,211,153,.34)') : '#DDE9E2'), padding: 14, gap: 12, marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headCopy: { flex: 1 },
  title: { color: (GENESIS_REPORT ? (light?'#152740':'#F8FAFF') : '#184735'), fontSize: 13, fontWeight: '900', letterSpacing: 0.5 },
  subtitle: { color: (GENESIS_REPORT ? (light?'#516179':'#C7D5EE') : '#577263'), fontSize: 11, marginTop: 3 },
  export: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: (GENESIS_REPORT ? (light?'#DCEFEA':'#203851') : '#F3FAF5'), borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, borderWidth: 1, borderColor: (GENESIS_REPORT ? (light?'#ABBBC9':'#42577D') : '#DCE8DF') },
  exportText: { color: GREEN, fontWeight: '800', fontSize: 11 },
  disabled: { opacity: 0.3 },
  switch: { flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: (GENESIS_REPORT ? (light?'#E8EDF2':'#172848') : '#EFF5F1'), gap: 4 },
  switchButton: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 10 },
  selected: { backgroundColor: GREEN },
  switchLabel: { fontSize: 13, fontWeight: '800', color: (GENESIS_REPORT ? (light?'#354862':'#D3E1FA') : '#486659') },
  selectedLabel: { color: GENESIS_REPORT ? (light?'#FFFFFF':'#061529') : '#FFFFFF' },
  range: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { width: 36, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: (GENESIS_REPORT ? (light?'#ABBBC9':'#42577D') : '#DCE8DF') },
  rangeText: { flex: 1, alignItems: 'center' },
  rangeTitle: { fontSize: 12, fontWeight: '900', color: (GENESIS_REPORT ? (light?'#152740':'#F8FAFF') : '#294A3B'), textAlign: 'center' },
  rangeSub: { fontSize: 10, color: (GENESIS_REPORT ? (light?'#516179':'#B6C6E1') : '#687B70'), marginTop: 3, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  metric: { width: '48%', flexGrow: 1, backgroundColor: (GENESIS_REPORT ? (light?'rgba(227,237,244,.88)':'rgba(24,42,75,.88)') : '#F4F8F5'), borderRadius: 12, padding: 11, minHeight: 76 },
  metricValue: { color: GREEN, fontSize: 19, fontWeight: '900' },
  metricLabel: { color: (GENESIS_REPORT ? (light?'#354862':'#D3E1FA') : '#556B60'), fontSize: 10, marginTop: 4, fontWeight: '700' },
  context: { fontSize: 11, color: (GENESIS_REPORT ? (light?'#516179':'#C7D5EE') : '#657A6D'), lineHeight: 16 },
  sectionTitle: { fontSize: 12, color: (GENESIS_REPORT ? (light?'#76501A':'#F3D399') : '#174A34'), fontWeight: '900', marginTop: 5 },
  search: { backgroundColor: (GENESIS_REPORT ? (light?'#E9EEF3':'#182749') : '#FAFCFA'), borderColor: (GENESIS_REPORT ? (light?'#ABBBC9':'#42577D') : '#DDE7E0'), borderWidth: 1, minHeight: 44, borderRadius: 11, paddingHorizontal: 12, fontSize: 13, color: GENESIS_REPORT ? (light?'#152740':'#F8FAFF') : '#1C3D2F' },
  count: { fontSize: 11, color: (GENESIS_REPORT ? (light?'#354862':'#D3E1FA') : '#51665B'), fontWeight: '700' },
  member: { borderColor: (GENESIS_REPORT ? (light?'#ABBBC9':'#42577D') : '#E0E9E3'), borderWidth: 1, borderRadius: 13, padding: 11, gap: 8 },
  memberHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: (GENESIS_REPORT ? (light?'#DCEFEA':'#203851') : '#E5F4EB'), justifyContent: 'center', alignItems: 'center' },
  initial: { color: GREEN, fontSize: 14, fontWeight: '900' },
  memberTitle: { flex: 1 },
  memberName: { color: (GENESIS_REPORT ? (light?'#152740':'#F8FAFF') : '#1C3D2F'), fontSize: 13, fontWeight: '800' },
  memberSubtitle: { color: (GENESIS_REPORT ? (light?'#516179':'#C7D5EE') : '#60786B'), fontSize: 10, marginTop: 3 },
  memberMetrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  memberRate: { fontSize: 10, fontWeight: '800', backgroundColor: (GENESIS_REPORT ? (light?'#DCEFEA':'#203851') : '#F2F8F4'), paddingVertical: 5, paddingHorizontal: 8, borderRadius: 7, color: GREEN },
  details: { borderTopWidth: 1, borderColor: (GENESIS_REPORT ? (light?'#ABBBC9':'#42577D') : '#E3EBE6'), paddingTop: 9, gap: 7 },
  detail: { fontSize: 11, lineHeight: 17, color: (GENESIS_REPORT ? (light?'#354862':'#E0EAFF') : '#394F43') },
  stage: { fontSize: 11, color: GREEN, paddingLeft: 10 },
  explain: { fontSize: 10, color: (GENESIS_REPORT ? (light?'#516179':'#B6C6E1') : '#697D71'), marginTop: 4, fontStyle: 'italic' },
  more: { alignItems: 'center', padding: 12, borderRadius: 10, backgroundColor: (GENESIS_REPORT ? (light?'#DCEFEA':'#203851') : '#F3F8F5') },
  moreLabel: { color: GREEN, fontSize: 12, fontWeight: '900' },
  center: { alignItems: 'center', gap: 8, paddingVertical: 22 },
  helper: { textAlign: 'center', color: (GENESIS_REPORT ? (light?'#516179':'#C7D5EE') : '#647769'), fontSize: 12 },
  errorBox: { borderRadius: 10, backgroundColor: (GENESIS_REPORT ? (light?'#FFEBEB':'#492B37') : '#FFF6F3'), padding: 12, gap: 9 },
  errorText: { color: (GENESIS_REPORT ? (light?'#A32D40':'#FFD0C6') : '#9E3528'), fontSize: 11 },
  retryText: { color: GREEN, fontWeight: '900', fontSize: 12 },
  footer: { color: (GENESIS_REPORT ? (light?'#516179':'#C7D5EE') : '#6A7E71'), fontSize: 10, lineHeight: 16 },
});

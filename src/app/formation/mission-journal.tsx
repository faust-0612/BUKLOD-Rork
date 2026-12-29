import { useLayoutEffect, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';

import { Button, Card, SectionTitle, shared } from '@/components/LegacyUI';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { submitFormationMissionJournal } from '@/lib/buklodFormationProgress';
import { colors } from '@/lib/theme';

export default function FormationMissionJournalScreen() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Redirect href="/(auth)/login" />;
  return <FormationMissionJournalForm key={user.id} owner={user.id} />;
}

type MissionJournalStatus = { id: string; validation_status: string | null; submitted_at: string | null };

function FormationMissionJournalForm({ owner }: { owner: string }) {
  const [missionField, setMissionField] = useState('');
  const [targetPeople, setTargetPeople] = useState('');
  const [observedNeed, setObservedNeed] = useState('');
  const [plannedAction, setPlannedAction] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [whatHappened, setWhatHappened] = useState('');
  const [peopleReached, setPeopleReached] = useState('');
  const [whatLearned, setWhatLearned] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [busy, setBusy] = useState(false);

  const [recent, setRecent] = useState<MissionJournalStatus[] | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState('');
  const statusLock = useRef(false);
  const saving = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function isCurrentOwner() {
    if (!active.current) return false;
    try {
      const { data, error } = await supabase.auth.getSession();
      return !error && active.current && data.session?.user.id === owner;
    } catch {
      return false;
    }
  }

  const loadRecent = async () => {
    if (statusLock.current || !active.current) return;
    statusLock.current = true;
    setStatusBusy(true);
    setStatusError('');
    setRecent(null);
    try {
      if (!await isCurrentOwner()) return;
      const { data, error } = await (supabase as any).from('buklod_formation_mission_journals')
        .select('id,validation_status,submitted_at')
        .eq('member_id', owner)
        .order('submitted_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false })
        .limit(5);
      if (!await isCurrentOwner()) return;
      if (error || !Array.isArray(data)) throw new Error('Status not available');
      setRecent(data);
    } catch {
      if (await isCurrentOwner()) setStatusError('Could not check your journal status. Please try again.');
    } finally {
      statusLock.current = false;
      if (active.current) setStatusBusy(false);
    }
  };

  const submit = async () => {
    if (saving.current || !active.current) return;
    if (plannedAction.trim().length < 5 && whatHappened.trim().length < 5) {
      return Alert.alert(
        'Mission Journal',
        'Describe your planned action or what happened.',
      );
    }

    saving.current = true;
    setBusy(true);
    try {
      if (!await isCurrentOwner()) return;
      await submitFormationMissionJournal({
        mission_field: missionField.trim() || undefined,
        target_people_group: targetPeople.trim() || undefined,
        observed_need: observedNeed.trim() || undefined,
        planned_action: plannedAction.trim() || undefined,
        target_date: targetDate.trim() || undefined,
        what_happened: whatHappened.trim() || undefined,
        people_reached_count: peopleReached.trim()
          ? Number(peopleReached)
          : undefined,
        what_learned: whatLearned.trim() || undefined,
        next_step: nextStep.trim() || undefined,
        follow_up_date: followUpDate.trim() || undefined,
        location_note: locationNote.trim() || undefined,
        create_bayanihan_action: true,
        action_category: 'MISSION',
      });

      if (!await isCurrentOwner()) return;
      Alert.alert('Submitted', 'Your mission journal entry was submitted for review.');
      router.back();
    } catch {
      if (await isCurrentOwner()) Alert.alert('Submission not confirmed', 'Check your entry status before trying again.');
    } finally {
      saving.current = false;
      if (active.current) setBusy(false);
    }
  };

  return (
    <ScrollView style={shared.screen} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>BUKLOD 107</Text>
      <Text style={shared.h1}>Mission Journal</Text>
      <Text style={shared.muted}>
        Record your mission field work, reflections, and next steps. Mentor
        validation is required.
      </Text>

      <SectionTitle>MY RECENT SUBMISSIONS</SectionTitle>
      <Card>
        <Button title={statusBusy ? 'CHECKING STATUS...' : 'CHECK MY JOURNAL STATUS'} onPress={loadRecent} />
        {!!statusError && <Text accessibilityRole="alert" style={shared.muted}>{statusError}</Text>}
        {recent?.length === 0 && <Text style={shared.muted}>No journal submissions found for this account.</Text>}
        {recent?.map(row => <View key={row.id} style={styles.statusRow}>
          <Text style={styles.label}>{row.validation_status?.replace(/_/g, ' ') || 'Status not available'}</Text>
          {!!row.submitted_at && <Text style={shared.muted}>{row.submitted_at.slice(0, 10)} · UTC</Text>}
          <Text style={shared.muted} selectable>Journal reference: {row.id}</Text>
        </View>)}
      </Card>

      <SectionTitle>MISSION FIELD</SectionTitle>
      <Card>
        <Field label="Mission Field / Community" value={missionField} onChange={setMissionField} />
        <Field
          label="Who are you trying to reach?"
          value={targetPeople}
          onChange={setTargetPeople}
        />
        <Field
          label="What need or opportunity did you observe?"
          value={observedNeed}
          onChange={setObservedNeed}
          multiline
        />
        <Field
          label="What action will you take?"
          value={plannedAction}
          onChange={setPlannedAction}
          multiline
        />
        <Field label="Target date" value={targetDate} onChange={setTargetDate} />
      </Card>

      <SectionTitle>AFTER ACTION</SectionTitle>
      <Card>
        <Field
          label="What happened?"
          value={whatHappened}
          onChange={setWhatHappened}
          multiline
        />
        <Field
          label="People reached / served (optional count)"
          value={peopleReached}
          onChange={setPeopleReached}
          keyboardType="number-pad"
        />
        <Field
          label="What did you learn?"
          value={whatLearned}
          onChange={setWhatLearned}
          multiline
        />
        <Field label="Next step" value={nextStep} onChange={setNextStep} multiline />
        <Field label="Follow-up date" value={followUpDate} onChange={setFollowUpDate} />
        <Field
          label="Location (optional, privacy-conscious)"
          value={locationNote}
          onChange={setLocationNote}
        />
      </Card>

      <Button
        title={busy ? 'SUBMITTING...' : 'SUBMIT MISSION JOURNAL'}
        onPress={submit}
      />
    </ScrollView>
  );
}

function Field({
  label,
  value,
  onChange,
  multiline,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  keyboardType?: 'default' | 'number-pad';
}) {
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.multiline]}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        keyboardType={keyboardType}
        placeholderTextColor={colors.muted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 48 },
  eyebrow: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
    color: colors.greenDark,
    marginBottom: 4,
  },
  label: { fontSize: 11, fontWeight: '800', color: colors.muted },
  input: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 10,
    backgroundColor: colors.white,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  statusRow: { paddingVertical: 8, gap: 4 },
});

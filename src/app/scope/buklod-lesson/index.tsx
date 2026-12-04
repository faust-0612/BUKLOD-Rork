import BuklodMentoringExemptionCard from '@/components/BuklodMentoringExemptionCard';
import BuklodTimedMentoringCard from '@/components/BuklodTimedMentoringCard';
import BuklodMentoringCommitmentCard from '@/components/BuklodMentoringCommitmentCard';
import { BuklodFaithRouteBoundary } from '@/components/BuklodFaithRouteBoundary';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  router,
  useFocusEffect,
  useLocalSearchParams,
} from 'expo-router';
import { useCallback } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BuklodLearningContent } from '@/app/(tabs)/learn';
import BuklodScopeLessonLicensesCard from '@/components/BuklodScopeLessonLicensesCard';
import BuklodPortalScrollView from '@/components/BuklodPortalScrollView';
import { useBuklodScope } from '@/providers/BuklodScopeProvider';
import { colors } from '@/lib/theme';

function readScopeId(
  value: string | string[] | undefined,
) {
  const raw = Array.isArray(value) ? value[0] : value;
  return String(raw ?? '').trim();
}

function ScopeBuklodLessonPortalScreenContent() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    scopeId?: string | string[];
    mentoringSessionId?: string | string[];
  }>();
  const routeScopeId = readScopeId(params.scopeId);
  const { activeScope } = useBuklodScope();

  const scopeId = routeScopeId || activeScope?.scope_id || '';
  const scopeName =
    activeScope?.scope_id === scopeId
      ? activeScope.name
      : 'this scope';

  useFocusEffect(
    useCallback(() => {
      // Portal content refreshes on focus via child components.
    }, []),
  );

  return (
    <>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + 8 },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={22}
            color={colors.greenDark}
          />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerEyebrow}>BUKLOD LESSON</Text>
          <Text style={styles.headerTitle}>Learning Portal</Text>
          <Text style={styles.headerSubtitle}>
            BUKLOD 101–107 · {scopeName}
          </Text>
        </View>
      </View>

      <BuklodPortalScrollView contentContainerStyle={styles.content}>
        <BuklodScopeLessonLicensesCard
          scopeId={scopeId}
          scopeName={scopeName}
          defaultExpanded
        />

        <BuklodMentoringCommitmentCard scopeId={scopeId} />
        <BuklodMentoringExemptionCard scopeId={scopeId} />
        <BuklodTimedMentoringCard scopeId={scopeId} focusSessionId={readScopeId(params.mentoringSessionId)} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Assigned mentors: report taught BUKLOD lessons with photo evidence"
          onPress={() => router.push('/faith/mentor-evidence' as any)}
          style={{
            backgroundColor:'#EDF7EF',borderRadius:14,padding:14,
            borderWidth:1,borderColor:'#CFE4D2',flexDirection:'row',
            alignItems:'center',gap:10,
          }}
        >
          <MaterialCommunityIcons name="account-supervisor-circle-outline" size={27} color="#1E7544"/>
          <View style={{flex:1}}>
            <Text style={{fontWeight:'900',color:'#185D38',fontSize:13}}>Mentor Teaching & Photo Evidence</Text>
            <Text style={{fontSize:11,color:'#5F7565',marginTop:3}}>
              Assigned mentors: report the actual lesson, attendees, teaching venue and summary with a consented photo. Track System Admin review and verified +15 BP.
            </Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={20} color="#1E7544"/>
        </Pressable>
        <BuklodLearningContent variant="embedded" />
      </BuklodPortalScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E8EFEA',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F4F7F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerEyebrow: {
    color: colors.greenDark,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  headerTitle: {
    color: '#173B2F',
    fontSize: 18,
    fontWeight: '900',
  },
  headerSubtitle: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
});

export default function ScopeBuklodLessonPortalScreen() {
  return <BuklodFaithRouteBoundary><ScopeBuklodLessonPortalScreenContent /></BuklodFaithRouteBoundary>;
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAudioPlayer } from 'expo-audio';

import { Button, Card, SectionTitle, shared } from '@/components/LegacyUI';
import BuklodSubmissionAdSlot from '@/components/BuklodSubmissionAdSlot';
import { BuklodAnswerValidationFeedback } from '@/components/education/BuklodAnswerValidationGate';
import {
  buildGeneratedLessonQuestionContext,
  buildLessonReflectionContext,
  isValidationAcceptable,
  validateBuklodResponse,
} from '@/lib/buklodAiResponseValidation';
import { pickGeneratedQuestions } from '@/lib/buklodQuestionEngine';
import { supabase } from '@/lib/supabase';
import {useAuth} from '@/providers/AuthProvider';
import {useNetwork} from '@/providers/NetworkProvider';
import {readLessonLocalDraft,saveLessonLocalDraft,clearLessonLocalDraft} from '@/lib/lessonLocalDraft';
import { colors } from '@/lib/theme';
import { warmBuklodAdOpportunity, showBuklodAdOpportunity } from '@/lib/buklodAdOpportunities';
import type { AIAnswerValidationResult } from '@/types/buklodAiValidation';

type Props = {
  lesson: any;
  enrollmentId: string | null | undefined;
  onSubmitted?: () => void | Promise<void>;
};

type AutomaticLessonResult = {
  ok?: boolean;
  status?: string;
  response_id?: string;
  auto_approved?: boolean;
  auto_approval_reason?: string | null;
  human_approval_required?: boolean;
};

function LessonAudio({ url }: { url: string }) {
  const player = useAudioPlayer(url);

  return (
    <Pressable
      onPress={() => {
        try {
          player.play();
        } catch {
          Alert.alert('Lesson Audio', 'Could not play this audio.');
        }
      }}
      style={styles.audioButton}
    >
      <Text style={styles.audioIcon}>▶</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.audioTitle}>PLAY LESSON AUDIO</Text>
        <Text style={styles.audioHint}>Listen while following the lesson.</Text>
      </View>
    </Pressable>
  );
}

function emptyAnswers(): string[] {
  return ['', '', '', ''];
}

export function LearningQuestionResponse(props:Props){
 const {user}=useAuth();
 return <LearningQuestionResponseContent key={(user?.id??'signed-out')+':'+props.enrollmentId+':'+props.lesson?.id} {...props}/>;
}
function LearningQuestionResponseContent({ lesson, enrollmentId, onSubmitted }: Props) {
  const {user}=useAuth();
  const {online}=useNetwork();
  const owner=user?.id??'';
  const [localSaved,setLocalSaved]=useState(false);
  const edited=useRef(false);
  const questions = useMemo(
    () =>
      pickGeneratedQuestions({
        fil: lesson?.generated_questions_fil,
        en: lesson?.generated_questions_en,
      }),
    [lesson?.id, lesson?.generated_questions_fil, lesson?.generated_questions_en],
  );

  const [answers, setAnswers] = useState<string[]>(emptyAnswers());
  const [reflection, setReflection] = useState('');
  const [busy, setBusy] = useState(false);
  const [validating, setValidating] = useState(false);
  const [answerValidations, setAnswerValidations] = useState<Array<AIAnswerValidationResult | null>>(
    emptyAnswers().map(() => null),
  );
  const [reflectionValidation, setReflectionValidation] = useState<AIAnswerValidationResult | null>(null);
  const [previouslySubmitted, setPreviouslySubmitted] = useState(false);
  const [reviewNeeded, setReviewNeeded] = useState(false);
  const [serverReceipt, setServerReceipt] = useState<string | null>(null);
  const [loadWarning, setLoadWarning] = useState('');
  // Guards the entire validation + submit RPC cycle against double tapping.
  const submissionLock = useRef(false);
  // Reuse only real, accepted, same-answer receipts after a partial AI outage.
  // Never cache a failed-open result or mark a lesson complete from this cache.
  const acceptedChecks = useRef(new Map<string, AIAnswerValidationResult>());

  useEffect(() => {
    acceptedChecks.current.clear();
  }, [lesson?.id, lesson?.content_hash]);

  useEffect(() => {
    warmBuklodAdOpportunity('formation_lesson_success');
  }, [lesson?.id]);

  useEffect(() => {
    let active = true;

    const loadExisting = async () => {
      if (!lesson?.id || !enrollmentId || !owner) return;
      try{
        const draft=await readLessonLocalDraft(owner,enrollmentId,lesson.id);
        if(!active)return;
        if(draft && draft.contentHash===String(lesson.content_hash??'') && !edited.current){
          setAnswers(draft.answers);setReflection(draft.reflection);setLocalSaved(true);
        }
      }catch{if(active)setLoadWarning('Could not restore secure local draft.');}
      if(!active)return;
      if(!online){setLoadWarning('Offline: save answers on this device. AI verification and completion need a connection.');return;}

      const { data: current, error: authError } = await supabase.auth.getUser();
      if (!active) return;
      if (authError || current.user?.id!==owner) {
        setLoadWarning('Could not check the saved lesson. Sign in or retry with a stable connection.');
        return;
      }
      const { data, error } = await supabase
        .from('learning_lesson_responses')
        .select('id,question_answers,reflection_text,submitted_at')
        .eq('user_id', current.user.id)
        .eq('lesson_id', lesson.id)
        .maybeSingle();

      if (!active) return;
      if (error) {
        setLoadWarning('Could not check your saved lesson status. Your answers may already be on the server.');
        return;
      }
      setLoadWarning('');

      if (data) {
        // An asynchronous status read must never overwrite newly typed input.
        if(edited.current)return;
        const local=await readLessonLocalDraft(owner,enrollmentId,lesson.id).catch(()=>null);
        if(!active||edited.current)return;
        if(local&&local.contentHash===String(lesson.content_hash??'')){
          setPreviouslySubmitted(true);setServerReceipt(String(data.id??''));return;
        }
        const saved = Array.isArray(data.question_answers)
          ? data.question_answers.map((x: any) => String(x ?? ''))
          : [];
        if (saved.length === 4) setAnswers(saved);
        setReflection(String(data.reflection_text ?? ''));
        setPreviouslySubmitted(true);
        setServerReceipt(String(data.id ?? ''));
      }
    };

    edited.current=false;
    setLocalSaved(false);
    setAnswers(emptyAnswers());
    setReflection('');
    setPreviouslySubmitted(false);
    setReviewNeeded(false);
    setServerReceipt(null);
    setLoadWarning('');
    void loadExisting().catch(()=>{if(active)setLoadWarning('Saved status unavailable. Your answers remain on this device.');});
    return () => {
      active = false;
    };
  }, [lesson?.id, enrollmentId, owner]);

  const updateAnswer = (index: number, value: string) => {
    edited.current=true;setLocalSaved(false);
    setAnswers((current) => {
      const next = [...current];
      while (next.length < 4) next.push('');
      next[index] = value;
      return next;
    });

    setAnswerValidations((current) => {
      const next = [...current];
      next[index] = null;
      return next;
    });
  };

  const validateAllFields = async (normalized: string[], reflectionText: string): Promise<boolean> => {
    setValidating(true);

    try {
      const nextAnswerValidations: Array<AIAnswerValidationResult | null> = [null, null, null, null];
      let allAnswersAcceptable = true;

      for (let index = 0; index < normalized.length; index += 1) {
        const questionContext = buildGeneratedLessonQuestionContext({
          lessonId: lesson.id,
          trackId: lesson.track_id ?? null,
          enrollmentId: enrollmentId ?? null,
          questionIndex: index + 1,
          questionText: questions[index] ?? '',
          lessonTitle: lesson.title ?? null,
          scriptureReference: lesson.scripture_reference ?? null,
          aiValidationContext: lesson.ai_validation_context,
        });
        const response = normalized[index] ?? '';
        const cacheKey = JSON.stringify([lesson.id, lesson.content_hash, questionContext.questionId, questionContext.questionText, response]);
        const cached = acceptedChecks.current.get(cacheKey);
        const result = cached && isValidationAcceptable(cached) && !cached.failOpen && cached.attemptId && cached.answerHash
          ? cached
          : await validateBuklodResponse({ questionContext, response });
        if (isValidationAcceptable(result) && !result.failOpen && result.attemptId && result.answerHash) {
          acceptedChecks.current.set(cacheKey, result);
        }
        nextAnswerValidations[index] = result;
        setAnswerValidations([...nextAnswerValidations]);
        // Check every field before returning feedback; one imperfect answer is not a failed lesson.
        if (!isValidationAcceptable(result)) allAnswersAcceptable = false;
      }

      const reflectionContext = buildLessonReflectionContext({
        lessonId: lesson.id,
        trackId: lesson.track_id ?? null,
        enrollmentId: enrollmentId ?? null,
        questionText: lesson.reflection_question ?? 'Write your personal reflection.',
        lessonTitle: lesson.title ?? null,
        scriptureReference: lesson.scripture_reference ?? null,
        aiValidationContext: lesson.ai_validation_context,
      });
      const reflectionKey = JSON.stringify([lesson.id, lesson.content_hash, reflectionContext.questionId, reflectionContext.questionText, reflectionText]);
      const cachedReflection = acceptedChecks.current.get(reflectionKey);
      const reflectionResult = cachedReflection && isValidationAcceptable(cachedReflection) && !cachedReflection.failOpen && cachedReflection.attemptId && cachedReflection.answerHash
        ? cachedReflection
        : await validateBuklodResponse({ questionContext: reflectionContext, response: reflectionText });
      if (isValidationAcceptable(reflectionResult) && !reflectionResult.failOpen && reflectionResult.attemptId && reflectionResult.answerHash) {
        acceptedChecks.current.set(reflectionKey, reflectionResult);
      }

      setAnswerValidations(nextAnswerValidations);
      setReflectionValidation(reflectionResult);
      return allAnswersAcceptable && isValidationAcceptable(reflectionResult);
    } finally {
      setValidating(false);
    }
  };

  const submit = async () => {
    if (!enrollmentId) {
      return Alert.alert('Learning', 'Start or enroll in this learning track first.');
    }

    if (questions.length !== 4) {
      return Alert.alert('Learning Questions', 'The four review questions are not ready yet.');
    }

    const normalized = answers.map((value) => value.trim());
    if (normalized.length !== 4 || normalized.some((value) => value.length < 10)) {
      return Alert.alert(
        'Answer All Questions',
        'Answer all four questions. Each answer must contain at least 10 characters.',
      );
    }

    const reflectionText = reflection.trim();
    if (reflectionText.length < 20) {
      return Alert.alert('Personal Reflection', 'Write a Personal Reflection with at least 20 characters.');
    }

    if (submissionLock.current) return;
    submissionLock.current = true;
    setBusy(true);
    // If checking fails before official completion, persist an authorized draft only.
    // Never overwrite a possibly committed completion after its RPC is attempted.
    let completionRpcStarted = false;

    try {
      if(!owner)throw Error('Original account required.');
      if(!online){
        await saveLessonLocalDraft(owner,enrollmentId,lesson.id,{answers:normalized,reflection:reflectionText,contentHash:String(lesson.content_hash??'')});
        setLocalSaved(true);setLoadWarning('Saved offline. Reopen this lesson online to complete AI checking.');
        Alert.alert('Saved offline','Your answers are saved securely. Online AI checking is still required.');
        return;
      }
      const {data:identity,error:identityError}=await supabase.auth.getUser();
      if(identityError||identity.user?.id!==owner)throw Error('Original account required.');
      const validated = await validateAllFields(normalized, reflectionText);
      if (!validated) {
        Alert.alert(
          'Review your answers',
          'Review the guidance on all answers and your reflection, then retry. There is no permanent failed grade or limit on revisions.',
        );
        return;
      }

      const {data:verified,error:verificationError}=await supabase.auth.getUser();
      if(verificationError||verified.user?.id!==owner)throw Error('Original account required.');
      completionRpcStarted = true;
      const { data, error } = await (supabase as any).rpc('complete_my_formation_lesson_v2', {
        p_enrollment_id: enrollmentId,
        p_lesson_id: lesson.id,
        p_question_answers: normalized,
        p_reflection: reflectionText,
      });

      if (error) throw error;

      const result = (data ?? {}) as AutomaticLessonResult;
      if (result.ok !== true || typeof result.response_id !== 'string') {
        throw new Error('No verified lesson receipt was returned. Check your progress before retrying.');
      }
      const approved = result.status === 'approved' || result.auto_approved === true;
      if(approved){await clearLessonLocalDraft(owner,enrollmentId,lesson.id).catch(()=>undefined);setLocalSaved(false);}
      setPreviouslySubmitted(true);
      setReviewNeeded(!approved);
      setServerReceipt(result.response_id);
      setLoadWarning('');
      // Ads are best effort after the authoritative database commit.
      // A failed ad must never tell the learner that their completion failed.
      if (approved) {
        try {
          await showBuklodAdOpportunity('formation_lesson_success');
        } catch {
          // Do not change a committed approval or award because of an ad failure.
        }
      }

      Alert.alert(
        approved ? 'Lesson completed' : 'Answers saved · Revise and retry',
        approved
          ? 'Your answers and reflection were saved, submitted, checked, and approved automatically. No Cluster Admin approval is required.'
          : 'Your answers are saved. Review the guidance and retry as often as needed. No failed grade or points penalty applies; completion rewards require verified approval.',
      );

      // The lesson is already committed. A failed dashboard refresh is not a failed submission.
      if (onSubmitted) {
        try {
          await onSubmitted();
        } catch {
          setLoadWarning('Saved successfully; progress refresh is temporarily unavailable. Reopen the lesson to refresh.');
        }
      }
    } catch (error: any) {
      let draftSaved = false;
      if (!completionRpcStarted && owner) {
        try{await saveLessonLocalDraft(owner,enrollmentId,lesson.id,{answers:normalized,reflection:reflectionText,contentHash:String(lesson.content_hash??'')});setLocalSaved(true);}catch{/* retain editor */}
      }
      if (online && owner && !completionRpcStarted && !previouslySubmitted) {
        // Never replace an existing (potentially approved) lesson response with a draft.
        // This RPC is authorization-bound and stores answers without approval or points.
        try {
          const {data:verified,error:verificationError}=await supabase.auth.getUser();
          if(verificationError||verified.user?.id!==owner)throw Error('Original account required.');
          const { data: draftId, error: draftError } = await (supabase as any).rpc('submit_learning_lesson_response_v1', {
            p_enrollment_id: enrollmentId,
            p_lesson_id: lesson.id,
            p_question_answers: normalized,
            p_reflection: reflectionText,
          });
          if (!draftError && typeof draftId === 'string') {
            draftSaved = true;
            setPreviouslySubmitted(true);
            setReviewNeeded(true);
          }
        } catch {
          // Preserve the on-screen inputs even when the draft endpoint is unavailable.
        }
      }
      const message = error?.message ?? 'Unable to verify this response. Your text remains available; check your connection and retry.';
      const warning = draftSaved
        ? `${message} Your answers and reflection were saved as a draft. The lesson is not completed yet.`
        : message;
      setLoadWarning(warning);
      Alert.alert('Could Not Complete Lesson', warning);
    } finally {
      submissionLock.current = false;
      setBusy(false);
    }
  };

  if (questions.length !== 4) {
    return (
      <>
        <SectionTitle>STUDY & REFLECTION</SectionTitle>
        <Card>
          <Text style={shared.muted}>The four lesson questions are being prepared.</Text>
        </Card>
      </>
    );
  }

  return (
    <>
      {!!lesson?.audio_url && (
        <>
          <SectionTitle>LESSON AUDIO</SectionTitle>
          <Card>
            <LessonAudio url={lesson.audio_url} />
          </Card>
        </>
      )}

      <SectionTitle>QUICK CHECK</SectionTitle>
      <Card>
        <Text style={styles.intro}>
          Sagutin ang lahat ng tanong sa sariling salita batay sa aralin. Bawat sagot ay dapat direktang tumugon sa tanong at may maikling paliwanag.
        </Text>

        {questions.map((question, index) => (
          <View key={`${lesson.id}-${index}`} style={styles.questionBlock}>
            <Text style={styles.questionNo}>Question {index + 1} of {questions.length}</Text>
            <Text style={styles.question}>{question}</Text>
            <TextInput
              multiline
              value={answers[index] ?? ''}
              onChangeText={(value) => updateAnswer(index, value)}
              placeholder="Direktang sagot + maikling paliwanag..."
              placeholderTextColor={colors.muted}
              style={styles.answer}
            />
            <BuklodAnswerValidationFeedback
              isValidating={validating}
              lastResult={answerValidations[index]}
              error={null}
            />
          </View>
        ))}
      </Card>

      <SectionTitle>PAGNINILAY</SectionTitle>
      <Card>
        {!!lesson?.reflection_question && (
          <Text style={styles.reflectionPrompt}>{lesson.reflection_question}</Text>
        )}
        <TextInput
          multiline
          value={reflection}
          onChangeText={(value) => {
            edited.current=true;setLocalSaved(false);
            setReflection(value);
            setReflectionValidation(null);
          }}
          placeholder="Type your reflection..."
          placeholderTextColor={colors.muted}
          style={styles.reflection}
        />
        <BuklodAnswerValidationFeedback
          isValidating={validating}
          lastResult={reflectionValidation}
          error={null}
        />
        <Text style={styles.helper}>Minimum 20 characters.</Text>
      </Card>

      {previouslySubmitted && (
        <View style={styles.savedBanner}>
          <Text style={styles.savedTitle}>{reviewNeeded ? '↻ SAVED · REVISION OPEN' : '✓ ANSWERS SAVED'}</Text>
          <Text style={styles.savedText}>
            {reviewNeeded
              ? 'No permanent fail. Use the feedback, improve your answers and submit again without a retry limit.'
              : 'Your submitted answers are saved. Check your official lesson progress for approval; no separate Admin submission is needed.'}
          </Text>
        </View>
      )}

      {localSaved&&<Text style={styles.helper}>Saved securely on this device • not yet completed</Text>}
      {!!loadWarning && <Text style={styles.helper}>{loadWarning}</Text>}
      <Text style={styles.helper}>Typing answers does not submit them. Tap COMPLETE LESSON and confirm the server receipt before leaving this screen. Revisions are unlimited and do not deduct points.</Text>
      {!!serverReceipt && <Text selectable style={styles.helper}>BUKLOD lesson receipt: {serverReceipt}</Text>}
      <BuklodSubmissionAdSlot placementId="formation_lesson_before_submit" />
      <Text style={styles.helper}>After a saved, approved completion, an optional sponsored break may appear. Ads never prevent submission.</Text>
      <Button
        title={
          busy || validating
            ? validating
              ? 'CHECKING...'
              : 'COMPLETING...'
            : !online ? 'SAVE OFFLINE'
            : previouslySubmitted
              ? 'UPDATE & COMPLETE LESSON'
              : '✓ COMPLETE LESSON'
        }
        onPress={submit}
      />
    </>
  );
}

const styles = StyleSheet.create({
  audioButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 62,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#EEF7F0',
    borderWidth: 1,
    borderColor: colors.line,
  },
  audioIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    textAlign: 'center',
    textAlignVertical: 'center',
    backgroundColor: colors.greenDark,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
  },
  audioTitle: { fontSize: 12, fontWeight: '900', color: colors.greenDark },
  audioHint: { marginTop: 3, fontSize: 10.5, color: colors.muted },
  intro: { fontSize: 13, lineHeight: 19, fontWeight: '700', color: colors.text },
  questionBlock: { marginTop: 17 },
  questionNo: { fontSize: 9.5, letterSpacing: 0.8, fontWeight: '900', color: colors.greenDark },
  question: { marginTop: 5, fontSize: 14, lineHeight: 21, fontWeight: '800', color: colors.text },
  answer: {
    minHeight: 90,
    marginTop: 9,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.white,
    textAlignVertical: 'top',
    color: colors.text,
  },
  reflectionPrompt: { marginBottom: 10, fontSize: 14, lineHeight: 21, fontWeight: '800', color: colors.text },
  reflection: {
    minHeight: 120,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.white,
    textAlignVertical: 'top',
    color: colors.text,
  },
  helper: { marginTop: 6, fontSize: 10, color: colors.muted },
  savedBanner: {
    marginVertical: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#EEF7F0',
    borderWidth: 1,
    borderColor: colors.line,
  },
  savedTitle: { fontSize: 11, fontWeight: '900', color: colors.greenDark },
  savedText: { marginTop: 4, fontSize: 11, color: colors.text },
});

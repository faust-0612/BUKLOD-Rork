import {supabase} from '@/lib/supabase';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function confirmSavedMentoringResponse(value:unknown) {
  if(typeof value!=='string'||!uuid.test(value))return null;
  try {
    const {data,error}=await (supabase as any).rpc('buklod_confirm_timed_mentoring_v1',{p_session_id:value});
    if(!error&&data?.state==='confirmation_received')return 'Confirmation received. Official verification is still pending.';
  } catch {
    // The official response is already saved. Do not encourage duplicate submission.
  }
  return 'Your answers are saved. If confirmation is still pending, reopen BUKLOD Lesson and tap Verify submitted mentoring session.';
}

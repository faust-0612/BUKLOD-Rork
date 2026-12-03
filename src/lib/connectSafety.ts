import { supabase } from '@/lib/supabase';
export type ConnectSafetyState = { blocked_by_me: boolean; contact_allowed: boolean };
function parseState(data: any): ConnectSafetyState {
  if (typeof data?.blocked_by_me !== 'boolean' || typeof data?.contact_allowed !== 'boolean') throw new Error('Safety status unavailable.');
  return data;
}
export async function readConnectSafety(peer: string) {
  const {data,error}=await (supabase as any).rpc('buklod_connect_block_state_v1',{p_peer:peer});
  if(error) throw new Error(error.message);
  return parseState(data);
}
export async function setConnectBlock(peer: string, blocked: boolean) {
  const {data,error}=await (supabase as any).rpc('buklod_connect_set_block_v1',{p_peer:peer,p_block:blocked});
  if(error) throw new Error(error.message);
  return parseState(data);
}

import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';

export type DailyEarnings = {
  status: 'PRELIMINARY' | 'PARTIAL' | 'NOT_ACTIVE' | 'UNAVAILABLE';
  period_key: string;
  days?: Array<{ date: string; estimated_minor: number | null; status: 'PRELIMINARY' | 'UNAVAILABLE' }>;
  estimated_total_minor?: number | null;
  withdrawable: false;
};

export async function loadMyDailyEarnings(): Promise<DailyEarnings | null> {
  const { data, error } = await withBuklodTimeout<{data: unknown;error: any}>(
    (supabase as any).rpc('get_my_buklod_daily_earnings_v1'), 7000, 'Daily earnings');
  if(error) {
    if(error.code==='PGRST202'||error.code==='42883') return null;
    throw new Error('Daily earnings unavailable');
  }
  const value=data as DailyEarnings | null;
  if(!value||value.withdrawable!==false||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value.period_key)
     ||!['PRELIMINARY','PARTIAL','NOT_ACTIVE','UNAVAILABLE'].includes(value.status)) throw new Error('Invalid daily earnings response');
  if(value.status==='NOT_ACTIVE'||value.status==='UNAVAILABLE') return value;
  const amount=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
  if(!Array.isArray(value.days)||value.days.length<1||value.days.length>31||
    value.days.some((d,i)=>!d||d.date!==value.period_key+'-'+String(i+1).padStart(2,'0')
      ||!['PRELIMINARY','UNAVAILABLE'].includes(d.status)
      ||(d.status==='PRELIMINARY'?!amount(d.estimated_minor):d.estimated_minor!==null))
    ||(value.status==='PRELIMINARY'?(!amount(value.estimated_total_minor)||value.days.some(d=>d.status!=='PRELIMINARY')):value.estimated_total_minor!==null))
    throw new Error('Invalid daily earnings response');
  return value;
}

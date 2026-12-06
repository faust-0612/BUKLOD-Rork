const DELAYS = [5000,15000,45000,120000];
export function connectOutboxRetryDelay(row,now=Date.now()) {
  return Math.max(0,Number(row.retry_at ?? 0)-now);
}
export function connectOutboxFailure(row,error,now=Date.now()) {
  const status=Number(error?.status ?? error?.statusCode ?? error?.status_code ?? 0);
  const code=String(error?.code ?? '').toUpperCase();
  const message=String(error?.message ?? error ?? '');
  const transient=[408,425,429,500,502,503,504,522].includes(status) ||
    ['ECONNRESET','ETIMEDOUT','ECONNABORTED','EAI_AGAIN','PGRST000','PGRST001','PGRST002'].includes(code) ||
    /network request failed|failed to fetch|fetch failed|timed out|timeout|connection reset|temporarily unavailable|network connection was lost|load failed/i.test(message);
  const attempts=Number(row.attempts ?? 0);
  if(transient && attempts<DELAYS.length) return {...row,state:'queued',attempts:attempts+1,retry_at:now+DELAYS[attempts]};
  return {...row,state:'failed',retry_at:0};
}

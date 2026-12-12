// BUKLOD official AdMob NETWORK report → QMP noncash preview.
// Native AdMob ad impressions are accounted for by Network reports, not
// third-party Mediation reports. Keep this source exclusive to prevent
// accidental double counting if mediation is added in the future.
// Deploy with JWT verification enabled. Invoke with a *server-only* service-role
// bearer token from a scheduled worker; never send this token to a device.
// Required secrets: ADMOB_OAUTH_CLIENT_ID, ADMOB_OAUTH_CLIENT_SECRET,
// ADMOB_OAUTH_REFRESH_TOKEN, BUKLOD_ADMOB_PUBLISHER_ID,
// BUKLOD_ADMOB_APP_ID. No client-side AdMob revenue can fund an estimate.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { hasGatewayVerifiedServiceRoleClaims, hasGatewayVerifiedServiceRoleSecretKey } from './gateway-service-role.mjs';
import { summarizeDatedAdmobReport } from './report-totals.mjs';
import { buildDailyReportCoverage } from './daily-report-coverage.mjs';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const requireEnv = (key: string) => {
  const value = (Deno.env.get(key) || '').trim();
  if (!value) throw new Error(`Missing server configuration: ${key}`);
  return value;
};
function dateParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}
async function fetchJson(url: string, init: RequestInit, timeoutMs: number) {
  // Retry only transport errors and transient upstream statuses, never
  // invalid_grant or other 4xx authorization/configuration errors.
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      if (attempt >= 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 800 + Math.random() * 400));
      continue;
    }
    if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
      // Discard the failed response; do not relay provider bodies.
      await response.body?.cancel().catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 1200 + Math.random() * 800));
      continue;
    }
    break;
  }
  // Never surface OAuth or report response bodies to callers or logs.
  if (!response.ok) {
    // Extract only standard non-sensitive OAuth error codes from the token
    // endpoint. NEVER log or relay descriptions, credentials or raw bodies.
    let oauthErrorCode: string | null = null;
    if (url === 'https://oauth2.googleapis.com/token') {
      const oauthFault = await response.json().catch(() => null);
      if (['invalid_grant', 'invalid_client', 'invalid_request',
        'unauthorized_client', 'temporarily_unavailable']
        .includes(String(oauthFault?.error))) {
        oauthErrorCode = String(oauthFault.error);
      }
    }
    throw Object.assign(
      new Error(`AdMob API request failed: HTTP ${response.status}`),
      { oauthErrorCode },
    );
  }
  return response.json();
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  // Authenticated, sanitized troubleshooting only; never return Google bodies.
  let reportStage: 'configuration' | 'oauth' | 'account' | 'network-report' | 'storage' = 'configuration';
  try {
    const url = requireEnv('SUPABASE_URL');
    const serviceRole = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim();
    // Security boundary: verify_jwt=true. The gateway validates legacy JWTs
    // or current sb_secret_ keys (minted compatibility). A modern secret key
    // is not itself a JWT; compare it only to this server's own expected key.
    // Both trusted paths are forbidden when verify_jwt=false.
    if (!token || !(hasGatewayVerifiedServiceRoleClaims(token)
      || hasGatewayVerifiedServiceRoleSecretKey(token, serviceRole)))
      return json({ error: 'Authorized scheduler required' }, 401);

    const clientId = requireEnv('ADMOB_OAUTH_CLIENT_ID');
    const clientSecret = requireEnv('ADMOB_OAUTH_CLIENT_SECRET');
    const refreshToken = requireEnv('ADMOB_OAUTH_REFRESH_TOKEN');
    const publisherId = requireEnv('BUKLOD_ADMOB_PUBLISHER_ID');
    const appId = requireEnv('BUKLOD_ADMOB_APP_ID');
    if (!/^pub-\d+$/.test(publisherId) || !/^ca-app-pub-\d+~\d+$/.test(appId))
      return json({ error: 'Invalid AdMob account/app configuration' }, 503);

    reportStage = 'oauth';
    const oauth = await fetchJson('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId, client_secret: clientSecret,
        refresh_token: refreshToken, grant_type: 'refresh_token',
      }),
    }, 12_000);
    if (!oauth?.access_token) throw new Error('AdMob OAuth access token was not returned');

    reportStage = 'account';
    const account = await fetchJson(
      `https://admob.googleapis.com/v1/accounts/${publisherId}`,
      { headers: { Authorization: `Bearer ${oauth.access_token}` } }, 12_000,
    );
    const timeZone = String(account?.reportingTimeZone || '');
    if (!timeZone || timeZone.length > 64) throw new Error('AdMob reporting timezone unavailable');
    const observedAt = new Date(); // Capture before report request; late responses cannot overwrite newer observations.
    const batchEnabled = Deno.env.get('BUKLOD_DAILY_QMP_BATCH_PREVIEW_ENABLED') === 'true';
    let date = dateParts(observedAt, timeZone);
    const manila = dateParts(observedAt, 'Asia/Manila');
    if (batchEnabled) {
      if (timeZone !== 'Asia/Manila') throw new Error('Provider timezone does not match Manila');
      const raw = await req.text();
      const body = raw.trim() ? JSON.parse(raw) : {};
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error:'Invalid report request'},400);
      const currentKey = `${manila.year}-${String(manila.month).padStart(2,'0')}`;
      const previousEnd = new Date(Date.UTC(manila.year,manila.month-1,0));
      const previousKey = previousEnd.toISOString().slice(0,7);
      if (body.period_key !== undefined && body.period_key !== currentKey && body.period_key !== previousKey) return json({error:'Invalid report period'},400);
      if (body.period_key === previousKey) date = {year:previousEnd.getUTCFullYear(),month:previousEnd.getUTCMonth()+1,day:previousEnd.getUTCDate()};
    }
    if (!batchEnabled && (date.year !== manila.year || date.month !== manila.month))
      throw new Error('Provider and Manila QMP months disagree');
    const periodKey = `${date.year}-${String(date.month).padStart(2, '0')}`;
    const reportDate = `${periodKey}-${String(date.day).padStart(2, '0')}`;
    const reportDay = reportDate.replace(/-/g, '');
    reportStage = 'network-report';
    const report = await fetchJson(
      `https://admob.googleapis.com/v1/accounts/${publisherId}/networkReport:generate`,
      { method: 'POST',
        headers: { Authorization: `Bearer ${oauth.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportSpec: {
          dateRange: { startDate: { year: date.year, month: date.month, day: 1 }, endDate: date },
          dimensions: ['DATE', 'APP'],
          dimensionFilters: [{ dimension: 'APP', matchesAny: { values: [appId] } }],
          metrics: ['ESTIMATED_EARNINGS'],
          localizationSettings: { currencyCode: 'PHP', languageCode: 'en-US' },
        } }),
      }, 20_000,
    );
    if (batchEnabled) {
      const coverage = buildDailyReportCoverage(report, appId, periodKey, reportDate, timeZone);
      reportStage = 'storage';
      const admin = createClient(url, serviceRole, { auth: { persistSession: false } });
      const {data:result,error} = await admin.rpc('buklod_write_admob_report_batch_v1', {
        p_period_key:periodKey,p_through_date:reportDate,p_days:coverage.days,
        p_source_reference:`OFFICIAL_ADMOB_NETWORK:${publisherId}:${appId}:${periodKey}:PHP`,
        p_reporting_time_zone:timeZone,p_observed_at:observedAt.toISOString(),
      });
      if(error || !['PRELIMINARY_ONLY','OLDER_REPORT_IGNORED'].includes(result?.status)) throw new Error('Batch storage failed');
      return json({status:'PRELIMINARY_ONLY',period_key:periodKey,report_date:reportDate,
        missing_dates:coverage.missingDates,result_status:result.status,finalized:false,cash_credited:false,withdrawable:false});
    }
    const { totalMicros, dayMicros } = summarizeDatedAdmobReport(report, appId, reportDay);
    const amountPhp = Number(totalMicros) / 1_000_000;
    const todayPhp = Number(dayMicros) / 1_000_000;
    // Atomic, service-only write. No cash allocation or payout.
    reportStage = 'storage';
    const admin = createClient(url, serviceRole, { auth: { persistSession: false } });
    const { data: result, error } = await admin.rpc('buklod_write_admob_daily_preview_v2', {
      p_period_key: periodKey, p_month_php: amountPhp, p_report_date: reportDate,
      p_today_php: todayPhp,
      p_source_reference: `OFFICIAL_ADMOB_NETWORK:${publisherId}:${appId}:${periodKey}:PHP`,
      p_reporting_time_zone: timeZone, p_observed_at: new Date().toISOString(),
    });
    if (error || !['PRELIMINARY_ONLY', 'OLDER_REPORT_IGNORED'].includes(result?.status))
      throw new Error('Estimate snapshot storage failed');
    return json({
      status: 'PRELIMINARY_ONLY',
      period_key: periodKey,
      amount_php: amountPhp,
      today_amount_php: todayPhp,
      report_date: reportDate,
      reporting_time_zone: timeZone,
      result_status: result.status,
      source: 'OFFICIAL_ADMOB_API',
      finalized: false, cash_credited: false, withdrawable: false,
    });
  } catch (error) {
    // Fail closed: never invent/estimate a value on OAuth, report, or DB error.
    const kind = error instanceof Error && error.message.startsWith('Missing server configuration')
      ? 'SOURCE_NOT_CONFIGURED'
      : 'SOURCE_UNAVAILABLE';
    // No OAuth response body, API key, publisher ID or refresh token is exposed.
    const statusText = error instanceof Error
      ? error.message.match(/^AdMob API request failed: HTTP ([0-9]{3})$/)?.[1] : null;
    const providerHttpStatus = statusText ? Number(statusText) : null;
    const maybeOauthCode = (error as { oauthErrorCode?: unknown } | null)?.oauthErrorCode;
    const safeOauthCode = ['invalid_grant', 'invalid_client', 'invalid_request',
      'unauthorized_client', 'temporarily_unavailable']
      .includes(String(maybeOauthCode)) ? maybeOauthCode : null;
    return json({
      error: kind,
      stage: reportStage,
      provider_http_status: providerHttpStatus,
      oauth_error_code: safeOauthCode,
    }, 503);
  }
});

// Private upstream for the rate-limited Academy verifier ingress. Deploy with platform JWT verification ON.
import { createClient } from 'npm:@supabase/supabase-js@2.112.2';
import { academyPaperPublicStatus } from '../_shared/academy-paper-verification.mjs';

const webOrigin = 'https://buklod.expo.app';
const cors = {
  'Access-Control-Allow-Origin': webOrigin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Type': 'application/json; charset=utf-8',
};
const json = (code: number, status: string) =>
  new Response(JSON.stringify({ status }), { status: code, headers: cors });

async function readBoundedBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw new Error('missing body');
  const buffer = new Uint8Array(256);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > buffer.length - length) throw new Error('body limit');
      buffer.set(value, length);
      length += value.length;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function gatewayMatches(supplied: string, configured: string) {
  const shape=/^[A-Za-z0-9_-]{43}$/;
  if(!shape.test(supplied)||!shape.test(configured))return false;
  let diff=0;
  for(let i=0;i<43;i++) diff|=supplied.charCodeAt(i)^configured.charCodeAt(i);
  return diff===0;
}
Deno.serve(async (req) => {
  if (req.headers.get('Origin') !== webOrigin) return json(403, 'unavailable');
  if (req.method !== 'POST') return json(405, 'not_verified');
  if (Deno.env.get('BUKLOD_ACADEMY_QR_INGRESS_UPSTREAM_ENABLED') !== 'true') return json(503, 'unavailable');
  if (!gatewayMatches(req.headers.get('x-buklod-qr-ingress') || '', Deno.env.get('BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1') || '')) return json(403, 'unavailable');
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type') || '')) {
    return json(415, 'not_verified');
  }

  let body;
  try { body = await readBoundedBody(req); }
  catch { return json(400, 'not_verified'); }

  const key = Deno.env.get('BUKLOD_ACADEMY_QR_KEY_V1') || '';
  const url = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!key || !url || !serviceKey) return json(503, 'unavailable');
  const budgetExceeded = new Error('lookup budget exceeded');
  try {
    const outcome = await academyPaperPublicStatus(body?.proof, key, async (awardId: string) => {
      const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await service.rpc('buklod_academy_qr_status_lookup_v1', { p_award_id: awardId });
      if (error) throw error;
      if (data?.limited === true) throw budgetExceeded;
      return data;
    });
    return json(200, outcome.status);
  } catch (error) {
    if (error === budgetExceeded) return json(429, 'unavailable');
    return json(503, 'unavailable');
  }
});


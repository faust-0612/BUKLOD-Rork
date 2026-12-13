import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { academyPaperPublicStatus, createAcademyPaperProof } from "../supabase/functions/_shared/academy-paper-verification.mjs";

const source = await readFile(new URL("../supabase/functions/buklod-academy-verify-paper-v1/index.ts", import.meta.url), "utf8");
const key = "ab".repeat(32);
const awardId = "a1b2c3d4-1234-4567-8000-000000000001";
const origin = "https://buklod.expo.app";
const proof = await createAcademyPaperProof(awardId, key);
function handler(env, row, onLookup) {
  let handle;
  runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;$/gm, "")), {
    Deno: { serve: (fn) => { handle = fn; }, env: { get: (name) => env[name] } },
    Response, Uint8Array, TextDecoder, academyPaperPublicStatus,
    createClient: (_url, _serviceKey, settings) => {
      assert.equal(settings.auth.persistSession, false);
      assert.equal(settings.auth.autoRefreshToken, false);
      return { rpc: (name, args) => {
        assert.equal(name, "buklod_academy_qr_status_lookup_v1");
        assert.deepEqual(Object.keys(args), ["p_award_id"]);
        assert.equal(args.p_award_id, awardId);
        onLookup();
        return { data: row, error: null };
      } };
    },
  });
  return handle;
}
const req = ({body = JSON.stringify({proof}), host = origin, method = "POST", content = "application/json"} = {}) =>
  new Request("https://example.test/verify", { method, headers: { Origin: host, "Content-Type": content }, body: method === "POST" ? body : undefined });
const env = {
  BUKLOD_ACADEMY_QR_ENABLED: "true", BUKLOD_ACADEMY_QR_KEY_V1: key,
  SUPABASE_URL: "https://fixture.test", SUPABASE_SERVICE_ROLE_KEY: "synthetic-only",
};

test("edge is opt-in, rejects foreign origin and blocks oversize requests before lookup", async () => {
  let looked = 0;
  const onLookup = () => ++looked;
  const off = handler({ ...env, BUKLOD_ACADEMY_QR_ENABLED: "false" }, null, onLookup);
  assert.equal((await off(req())).status, 503);
  const on = handler(env, null, onLookup);
  assert.equal((await on(req({host:"https://other.test"}))).status, 403);
  assert.equal((await on(req({method:"GET"}))).status, 405);
  assert.equal((await on(req({content:"text/plain"}))).status, 415);
  assert.equal((await on(req({body: "x".repeat(257)}))).status, 400);
  assert.equal(looked, 0);
});

test("public edge filters private fields and cannot look up arbitrary award ID", async () => {
  let looked = 0;
  const handle = handler(env, { status: "ISSUED", paper_status: "READY", user_id: "fixture" }, () => ++looked);
  const invalid = await handle(req({body: JSON.stringify({proof: awardId})}));
  assert.deepEqual(await invalid.json(), {status:"not_verified"});
  assert.equal(looked, 0);
  const valid = await handle(req());
  assert.equal(valid.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await valid.json(), {status:"issued"});
  assert.equal(looked, 1);
});

test("budget exhaustion fails closed without reporting a valid certificate", async () => {
  let looked = 0;
  const handle = handler(env, { limited: true }, () => ++looked);
  const response = await handle(req());
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {status:"unavailable"});
  assert.equal(looked, 1);
});

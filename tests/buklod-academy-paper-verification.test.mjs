import assert from "node:assert/strict";
import test from "node:test";
import { createAcademyPaperProof, readAcademyPaperProof, academyPaperVerificationLink, academyPaperPublicStatus }
  from "../supabase/functions/_shared/academy-paper-verification.mjs";

const a = "a1b2c3d4-1234-4567-8000-000000000001";
const key = "12".repeat(32);
const other = "ab".repeat(32);

test("round trips opaque proof with randomized IV and does not encode an obvious identifier", async () => {
  const proof = await createAcademyPaperProof(a, key);
  const second = await createAcademyPaperProof(a, key);
  assert.notEqual(proof, second);
  assert.ok(!proof.includes(a));
  assert.equal(await readAcademyPaperProof(proof, key), a);
  assert.equal(await readAcademyPaperProof(second, key), a);
});

test("requires correct key and rejects malformed, modified and unknown-version proofs without lookup", async () => {
  const proof = await createAcademyPaperProof(a, key);
  const mutate = proof.slice(0, 3) + (proof[3] === "A" ? "B" : "A") + proof.slice(4);
  assert.equal(await readAcademyPaperProof(proof, other), null);
  const noLookup = () => assert.fail("invalid proof attempted database lookup");
  for (const value of [mutate, proof + "x", "v2." + proof.slice(3), a, "", null, { proof }]) {
    assert.deepEqual(await academyPaperPublicStatus(value, key, noLookup), { status: "not_verified" });
  }
  await assert.rejects(() => createAcademyPaperProof(a, ""), /key not configured/);
});

test("returns only issuance state, not private fields or a PDF verification claim", async () => {
  const proof = await createAcademyPaperProof(a, key);
  for (const [row, status] of [
    [{ status: "ISSUED", paper_status: "READY", full_name: "Fixture", user_id: "never", paper_path: "private" }, "issued"],
    [{ status: "REVOKED", paper_status: "READY" }, "revoked"],
    [{ status: "ON_HOLD", paper_status: "READY" }, "not_verified"],
    [{ status: "ISSUED", paper_status: "PENDING" }, "not_verified"],
    [null, "not_verified"],
  ]) assert.deepEqual(await academyPaperPublicStatus(proof, key, (id) => {
    assert.equal(id, a);
    return row;
  }), { status });
  await assert.rejects(() => academyPaperPublicStatus(proof, key, () => Promise.reject(new Error("offline"))), /offline/);
});

test("fixed HTTPS domain with fragment only and no query or arbitrary destination", async () => {
  const proof = await createAcademyPaperProof(a, key);
  const link = new URL(academyPaperVerificationLink(proof));
  assert.equal(link.origin, "https://buklod.expo.app");
  assert.equal(link.pathname, "/verify-academy-certificate.html");
  assert.equal(link.search, "");
  assert.equal(link.hash, "#" + proof);
  assert.throws(() => academyPaperVerificationLink("https://example.org/" + proof));
});

test("web page sends only the proof in the POST body and renders status text", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const client = await readFile(new URL("../public/verify-academy-certificate.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/verify-academy-certificate.html", import.meta.url), "utf8");
  assert.match(html, /no-referrer/);
  assert.match(html, /does not check the contents/);
  assert.doesNotMatch(html, /<script[^>]+src=['"]https?:/);
  const proof = await createAcademyPaperProof(a, key);
  const link = new URL(academyPaperVerificationLink(proof));

  for (const [status, expected] of [
    ["issued", "Issuance record confirmed."],
    ["revoked", "This certificate has been revoked."],
    ["not_verified", "Issuance could not be confirmed."],
    ["error", "Verification is temporarily unavailable. Try again shortly."],
  ]) {
    const output = { textContent: "" };
    await runInNewContext(client, {
      document: { getElementById: () => output, querySelector:()=>({content:'https://buklod-academy-qr.vercel.app/api/verify-academy-qr'}) },
      location: link,
      AbortController,
      setTimeout,
      clearTimeout,
      fetch: async (url, opts) => {
        assert.equal(url, 'https://buklod-academy-qr.vercel.app/api/verify-academy-qr');
        assert.equal(new URL(url).search, "");
        assert.ok(!url.includes(proof));
        assert.equal(opts.method, "POST");
        assert.equal(opts.credentials, "omit");
        assert.equal(opts.cache, "no-store");
        assert.equal(opts.referrerPolicy, "no-referrer");
        assert.deepEqual(JSON.parse(opts.body), { proof });
        return { ok: status !== "error", json: async () => ({ status, extra: "ignored" }) };
      },
    });
    assert.equal(output.textContent, expected);
  }
});

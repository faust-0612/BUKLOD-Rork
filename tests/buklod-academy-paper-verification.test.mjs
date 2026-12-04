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

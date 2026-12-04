// Server-side only. Never bundle the verification key into an app or web build.
// This proof locates an issuance record; it does not authenticate PDF contents.
const context = new TextEncoder().encode("buklod:academy-paper:verification:v1");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const proofFormat = /^v1\.[A-Za-z0-9_-]{59}$/; // 12-byte IV, 16-byte UUID and 16-byte authentication tag total 44 bytes.
const origin = "https://buklod.expo.app";
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (value) => Uint8Array.from(value.match(/../g), (pair) => Number.parseInt(pair, 16));
const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));

async function importKey(keyHex, operation) {
  if (typeof keyHex !== "string" || !/^[a-f0-9]{64}$/i.test(keyHex)) {
    throw new TypeError("Academy verification key not configured");
  }
  return crypto.subtle.importKey("raw", fromHex(keyHex), "AES-GCM", false, [operation]);
}

export async function createAcademyPaperProof(awardId, keyHex) {
  if (typeof awardId !== "string" || !uuid.test(awardId)) throw new TypeError("Invalid award ID");
  const key = await importKey(keyHex, "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: context, tagLength: 128 },
    key, fromHex(awardId.replace(/-/g, "")),
  ));
  const envelope = new Uint8Array(iv.length + ciphertext.length);
  envelope.set(iv);
  envelope.set(ciphertext, iv.length);
  return "v1." + encode(envelope);
}

export async function readAcademyPaperProof(value, keyHex) {
  if (typeof value !== "string" || !proofFormat.test(value)) return null;
  const key = await importKey(keyHex, "decrypt");
  try {
    const envelope = decode(value.slice(3));
    if (envelope.length !== 44 || encode(envelope) !== value.slice(3)) return null;
    const plain = new Uint8Array(await crypto.subtle.decrypt({
      name: "AES-GCM", iv: envelope.subarray(0, 12), additionalData: context, tagLength: 128,
    }, key, envelope.subarray(12)));
    if (plain.length !== 16) return null;
    const x = hex(plain);
    return [x.slice(0, 8), x.slice(8, 12), x.slice(12, 16), x.slice(16, 20), x.slice(20)].join("-");
  } catch {
    return null;
  }
}

export function academyPaperVerificationLink(proof) {
  if (typeof proof !== "string" || !proofFormat.test(proof)) throw new TypeError("Invalid verification proof");
  // Fragment keeps the token out of the initial HTTP request and referrer.
  return origin + "/verify-academy-certificate.html#" + proof;
}

export async function academyPaperPublicStatus(proof, keyHex, lookup) {
  const awardId = await readAcademyPaperProof(proof, keyHex);
  if (!awardId) return { status: "not_verified" };
  const record = await lookup(awardId);
  if (record?.paper_status !== "READY") return { status: "not_verified" };
  if (record.status === "ISSUED") return { status: "issued" };
  if (record.status === "REVOKED") return { status: "revoked" };
  return { status: "not_verified" };
}

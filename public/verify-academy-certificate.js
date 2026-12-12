"use strict";
(async () => {
  const output = document.getElementById("result");
  if (!output) return;
  let proof = location.hash.slice(1);
  if (!/^v1\.[A-Za-z0-9_-]{59}$/.test(proof)) {
    output.textContent = "Scan the QR code on your certificate to check its issuance record.";
    return;
  }
  // The static export is disabled until an explicitly reviewed managed ingress
  // origin is installed by the export packager. Never fall back to Supabase.
  const endpoint = document.querySelector('meta[name="buklod-academy-qr-ingress"]')?.content || '';
  // Do not persist the proof or send it in a URL.
  let timer;
  try {
    if (!/^https:\/\/buklod-academy-qr\.vercel\.app\/api\/verify-academy-qr$/.test(endpoint)) throw new Error('Verification ingress unavailable');
    // Older Android WebViews support AbortController but not AbortSignal.timeout.
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(endpoint, {
      method: "POST", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "error",
      headers: {"Content-Type": "application/json"}, body: JSON.stringify({proof}),
      signal: controller.signal,
    });
    const data = response.ok && await response.json();
    output.textContent = data?.status === "issued" ? "Issuance record confirmed."
      : data?.status === "revoked" ? "This certificate has been revoked."
      : data?.status === "not_verified" ? "Issuance could not be confirmed."
      : "Verification is temporarily unavailable. Try again shortly.";
  } catch {
    output.textContent = "Verification is temporarily unavailable. Try again shortly.";
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    proof = "";
  }
})();

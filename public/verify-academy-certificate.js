"use strict";
(async () => {
  const output = document.getElementById("result");
  let proof = location.hash.slice(1);
  if (!/^v1\.[A-Za-z0-9_-]{59}$/.test(proof)) {
    output.textContent = "Scan the QR code on your certificate to check its issuance record.";
    return;
  }
  // Do not persist the proof or send it in a URL.
  try {
    const response = await fetch("https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-academy-verify-paper-v1", {
      method: "POST", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
      headers: {"Content-Type": "application/json"}, body: JSON.stringify({proof}),
      signal: AbortSignal.timeout(8000),
    });
    const data = response.ok && await response.json();
    output.textContent = data?.status === "issued" ? "Issuance record confirmed."
      : data?.status === "revoked" ? "This certificate has been revoked."
      : data?.status === "not_verified" ? "Issuance could not be confirmed."
      : "Verification is temporarily unavailable. Try again shortly.";
  } catch {
    output.textContent = "Verification is temporarily unavailable. Try again shortly.";
  } finally {
    proof = "";
  }
})();

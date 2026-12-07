# Academy QR managed ingress candidate

The browser must never call the JWT-protected Supabase function directly.
This server-only, opt-in bridge sends a legacy anonymous gateway JWT and a
separate QR-only random token to the protected v2 upstream. A service-role
key is explicitly rejected by the bridge and must remain in Supabase.
Both services fail closed; the v1 upstream remains unchanged in standby.

The source can be deployed from `services/academy-qr-ingress` after checking
the owner's hosting scope and budget. No service, credential, Firewall rule
or public DNS is created by the PR. Configure the managed Vercel Firewall SDK
rule `buklod-academy-qr-proof-v1`, using the provider's default IP subject.
The bridge refuses to forward if the managed check is unavailable, failed
or not explicitly allowed. Response and request bodies are bounded; only
status crosses back to the browser. Proofs are not logged or sent in URLs.

Store the QR-only ingress token under `BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1`
on both server platforms; never embed it in the app or public files. Keep
gateway JWT verification enabled for v2. Leave
`BUKLOD_ACADEMY_QR_INGRESS_ACTIVE` and
`BUKLOD_ACADEMY_QR_INGRESS_UPSTREAM_ENABLED` off until cutover proof.
Verify against synthetic certificates only, checking policy allow/deny,
privacy, throttle, correct status, and rollback. The bundled QR page still
needs the verified bridge URL and actual hosted assets. Do not change
issuance or publish a browser URL until the coordinated release is ready.

Browser export is now intentionally disabled (`connect-src 'none'`) unless the exact reviewed relay is explicitly configured after export. Proposed project hostname: `buklod-academy-qr.vercel.app`; this is a candidate identity, not an ownership or availability claim. After verifying actual project ownership, managed Firewall rule, upstream flags, synthetic status and rollback, run `node scripts/configure-academy-qr-web-export.mjs dist https://buklod-academy-qr.vercel.app` as part of protected web packaging. It changes only the exported HTML, not tracked source; the resulting web artifact must be verified and approved again before issuance. Do not run the configuration or enable issuance until that evidence exists. No direct browser fallback to v1.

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

The exported browser uses `connect-src 'none'` and an empty ingress endpoint.
The packaging command exits with an error until protected release evidence
independently approves the exact web artifact and relay. The proposed
hostname alone gives no authority to forward proofs. The current protected
Genesis approval covers an Android artifact and its prepared backend receipt.

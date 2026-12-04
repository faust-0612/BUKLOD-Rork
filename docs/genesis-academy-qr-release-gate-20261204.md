# Academy certificate QR release gate

This candidate only verifies an issuance record, not the contents of a PDF. A copied QR code can still point to the referenced record. Do not describe this as a document integrity check. Prior immutable PDFs do not gain a QR code and are not reissued.

Before enabling issuance: verify the static page is delivered directly by official Expo Hosting, without the session gate, redirects, analytics, or third-party scripts; check the page and the staged verifier with an isolated synthetic award; document ingress throttling and request-log redaction, verify that POST body proofs are not retained, and scan a rendered synthetic PDF on a phone. Browser CORS is not ingress authentication. Verify the function is deployed from the reviewed revision, then enable verification before enabling PDF embedding. Both flags are initially off.

Provide a random 32-byte server-only key encoded as hex. Preserve it securely for the lifetime of v1 certificates. Replacing it invalidates existing printed proofs; routine rotation therefore requires a new version with v1 still available, not an in-place replacement. To stop new QR issuance, turn off the issuer flag first and keep the known-good verifier available. Never silently reissue an existing PDF, expose personal data, or announce the QR feature before smoke tests pass.

# BUKLOD Genesis government updates — DEV intake

Source-only, not a production or staging authorization. Public Home launcher is Genesis-only, identical mobile and web/desktop; no new native dependency, no reward mutations. Opens only on demand.

The existing city bulletin remains unchanged. New edge function uses fixed official agency domains, Google News RSS discovery with headline-only labeling, optional authorized WordPress content and Meta page published posts. No private Facebook content or scraping.

Before deploying the function to staging, independently confirm agency identity, endpoint behavior, rights for republication (especially in an ad-supported app), Meta Page Public Content Access and permitted retention. Set server-side BUKLOD_APPROVED_GOVERNMENT_WP_SOURCES to confirmed registry IDs, BUKLOD_APPROVED_FACEBOOK_PAGES_JSON to confirmed agency IDs mapped to numeric Page IDs, and BUKLOD_META_PAGE_READ_TOKEN to approved read credential. Never put secrets in Expo. Default full-text adapters are disabled until approved; discovery is not represented as full text. Optionally set BUKLOD_APPROVED_FACEBOOK_PHOTO_SOURCES for explicitly approved image sources, with only trusted fbcdn.net URLs and user-initiated loading. Full post text and photo URLs are not persisted on device; stale server fallback serves headlines only. Embedded videos, direct PAGASA/PHIVOLCS bulletin adapters, push notifications and admin source management remain follow-ups. No private user location is sent. Verify source availability from staging, expired/withdrawn content, transport failure, CORS, auth, and native/web UI. No live deployment authorized by this commit.

Run: node --test tests/genesis-government-updates-20261202.test.mjs

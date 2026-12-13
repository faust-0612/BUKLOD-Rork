# Incoming call native acceptance — DEV/RC only

Fresh Stream ringing calls target the selected organization's, sub-organization's or cluster's active roster. Personal calls and non-ringing PTT remain separate. A source test is not proof of actual native delivery.

Mandatory two-device acceptance before release: record exact APK/AAB, versionCode, runtime, commit, EAS build/update ID, Firebase project, Stream provider and anonymized receipt/timing. Never log credentials or device tokens.

| Test | Required result |
|---|---|
| Org/Sub-org/Cluster audio and video | Correct active roster, ring, accept/decline |
| Recipient in another app | Native incoming notification and ringtone/vibration as permitted |
| Lock screen | Native alert and answer action, subject to OS permissions |
| App swiped away, not force-stopped | FCM wake, incoming alert and accept flow |
| Near-expiry session / weak network | Same-account refresh, no stale token |
| Logout / account switch | No private call details for previous account |
| No network / denied permissions / OS force-stop / OEM restrictions | Explicit limitation; no guaranteed ring |
| Repeated, canceled, missed calls | Fresh IDs, no stale call UI |
| Main and standalone on same device | Each registered client may ring; no stale surface after resolution |
| PTT and media | Preserve existing isolation |

Connect uses package org.mzbministry.buklod.connect and pinned Firebase project buklod-efa4a; its QA and production FCM provider is firebase-video-production. Dedicated EAS project/channel continue to isolate QA. Verify actual Firebase Android client, Stream dashboard FCM credentials, device registration and exact artifact. iOS requires APNs/VoIP native acceptance separately.

Status: SOURCE CHANGE ONLY; no device or production verification. Do not promote until exact artifact acceptance is recorded.

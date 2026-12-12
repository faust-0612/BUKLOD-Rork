# Genesis dashboard navigation performance acceptance
Status: DEV; actual Android/browser evidence required before staging promotion and production OTA.
Preserve authenticated account/scope boundaries, existing first-view ad policy, media focus, navigation history and signed release artifacts.

## Required device gate
- On the exact served staging update, test all five bottom dashboard destinations, first visits and warm returns, including Cluster and scoped-to-Public transitions.
- Record release SHA, update ID, runtime, device, network conditions and at least 20 warm switches per platform. Repeat with slow/offline network and rapid alternating taps.
- Targets: visible touch acknowledgement <= 50 ms; warm dashboard frame <= 100 ms; first dashboard shell <= 300 ms. Report p50/p95 and missed thresholds; use actual frame capture or Android frame metrics, not route-state timing alone.
- Route changes must not wait for ad fill, optional contact enrichment or remote scope persistence. Uncached protected scope access must still be verified.
- Preserve data/scroll where supported, no wrong-account or wrong-scope flash, no blocked or duplicate navigation, no hidden media/audio playback, and existing ad rendering/safety.
- Local bounded JS route-frame samples from readDashboardNavigationSamples are diagnostic proxies only. A timer fallback or source test is not proof of physical latency.
- If any target is missed, isolate and fix before promotion. No production changes or financial/backend changes in this DEV patch.

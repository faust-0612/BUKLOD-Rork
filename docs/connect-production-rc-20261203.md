# Connect production-configured RC — 2026-12-03

Source baseline: 0a7ea00694157b2cc669bfd124ab581afcefbd1a. Both original QA and optimized QA workflow status succeeded. Production and QA native profiles share the independent Connect project and Supabase backend but differ in APP_VARIANT and EXPO_PUBLIC_APP_ENV. Do not republish staging-compiled bundles onto the Play AAB channel.

This release builds production-environment JS only for both existing Android runtimes (connect-1.0.1 and connect-1.0.2) and publishes exclusively to connect-rc-20261203. It must not move or publish to connect-production or MAIN. The user has authorized production promotion, but the existing release gates remain: exact server receipts, device verification, and provider-side blocked incoming-call enforcement. No such evidence is claimed by this file. Production promotion is blocked until the gates pass. No native build or database changes are required for this RC.

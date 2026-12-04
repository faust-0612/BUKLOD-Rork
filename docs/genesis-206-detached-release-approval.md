# Detached Genesis release approval

Freeze and verify the complete source SHA first. Then put the reviewed release authorization JSON into the restricted GitHub Actions secret `BUKLOD_SEASON2_RELEASE_APPROVAL_JSON`. Do not commit a JSON file that claims to contain its own commit SHA: adding it changes the SHA.

The Android and web production workflows use the same record at the early and final release checks. The guard requires the exact approved MAIN SHA, rejects ambiguous file-plus-secret input, and does not log the record. The workflow removes it before invoking the deployment CLI. The existing marker policy, native/update identity tests, staging evidence, ownership, automated QA, backend and rollback acceptance remain in force. If the manual device exception is used, it must be recorded honestly and never filled in as a device pass.

This patch supplies no approval, secrets, live action or placeholder IDs. After a new source commit, the prior approval will no longer match.

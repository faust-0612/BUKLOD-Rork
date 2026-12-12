# Protected direct Genesis Android OTA

The coordinated exact GitHub Actions artifact is already Android-only. Use
a protected main release dispatch to download the verified archive, check the
run and artifact identity, and deliver the existing bundle directly to the
original Expo production branch. Do not do an intermediate Expo upload.

Protected detached authorization still binds the release checkout. Its
`androidOta` record separately binds the original artifact source SHA,
release SHA, Actions run and artifact IDs, archive SHA-256, Android bundle
SHA-256, package, Expo project, channel, runtime and an exact backend receipt ID.
The source must be an ancestor of the release checkout; every differing path
must be a narrow release-operations path. No input permits a new app source.

The read-only draft rehearsal obtains only the GitHub Actions artifact. It
does not use Expo credentials or a production backend receipt. The protected
production job still requires fresh coordinated backend and rollback evidence.
It checks runtime and unchanged 1.3.2 baseline before writing, then verifies
served bundle bytes and unchanged mapping and legacy launch identity. An
uncertain write is not retried. Mandatory update and announcement are
not part of the publisher and depend on verified client and backend success.

Artifact 15970773826 and run 47609649949 are initial exact-source evidence for
the current draft. The artifact is not itself authority to execute production.

## Explicit preserved archive route (candidate)
The original Actions identity and source/bundle/ZIP digests stay unchanged. An optional `androidOta.preservedArchive` in the detached approval must exactly equal the pinned preservation record: `{"workflowRunId":48968345458,"artifactId":16614028400,"archiveSha256":"1307dd4681d4328281fb567176f3a810f942b2fb5d697f6f16cbd67481b84876","sourceSha":"bede5ae8e455ee1333d967b823be6ef1eb23f82c"}`. The reader independently verifies the original successful export run and the successful preservation run, artifact metadata and both outer and inner hashes, then runs the unchanged Android archive verifier. No arbitrary backup or automatic fallback. This route requires review and a newly bound final release SHA, all existing backend and rollback evidence, and the same protected MAIN dispatch. The preservation workflow alone never authorizes production. No app code or export is changed.

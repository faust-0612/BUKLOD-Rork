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

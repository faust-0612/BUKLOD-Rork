# Government Updates regional fallback

The same locality logic applies nationwide without a municipality-specific
feed rollout. PIA city-only datelines carry just the published city; explicit
municipality/province pairs keep both fields. A city-only result never claims
a province match or reclassifies an ordinary indexed article as official.

The client distinguishes a checked feed with no match from incomplete or
unavailable primary locality sources. It provides the official PIA regional
news page as a geographically neutral fallback. This link is not a scraped
feed and does not assert that every LGU has current headlines. A blocked or
challenged upstream response is not treated as a successful empty feed.
No exact user locality is sent to PIA or external source APIs.

The official web directory rendered in public search, while the ordinary
direct requests from the release environment were challenged. Production
scheduled snapshot, provider health and an authorized direct locality
end-to-end readback are still required before calling the feature live.

## Protected scheduler

Production catalog has the snapshot table but no named refresh schedule.
The default pg_net queue is readable by low-privilege database roles in
this project, so it is not used for the private refresh token. Instead the
main GitHub Actions schedule uses the existing production environment, a
dedicated sync secret and an anonymous gateway JWT (never a service key).
It remains standby unless expressly enabled, with no PR/branch execution.
Hosted scheduled mode and both matching secret settings must be
verified before activation. This avoids disclosing the sync secret in
database queue rows or command strings. A unit test and a passing
read-only source gate are not evidence of a production refresh.

# BUKLOD Empire — Release and reconciliation ledger

## 2026-11-28 — Stage 1 diagnostic evidence (PARTIAL, not RC)

Owner-provided ten screenshots of a Unity Development Build (offline test, not for release) show a Phan lobby, a new-match confirmation, live battlefield at 00:07, 01:43 and 02:31, level/gold/KDA/units changing, and visible Shop, Village, Market, Loadout and Field interfaces. This demonstrates running gameplay and UI availability, not successful individual purchases, economic transactions, animations, or every hero. Different skill icon sets appear in match captures, but selected hero identity is not established for each. Screenshots do not establish zero console errors, actual FPS, all 13 hero starts, or exact installed APK SHA-256. No claim of release approval or premium art.

Expected source baseline from owner's PowerShell HEAD: `be37e5d0bbe3360ca7556869a59dbd7bed5a30aa`. Documentation-only successor: `678862a740826d5518045f61dd7b70e85d31ecb5`. Candidate receipt, installed APK identity and console log still required. Existing candidate script emits `*.apk.candidate.json` with sourceRevision, package, sha256, bytes, artifactSignatureVerified, deviceVerified, editModeVerified and productionApproved. Do not rewrite this original receipt to assert acceptance. Record device evidence separately. Raw owner screenshots remain in conversation; do not publish to public repository without authorization.

Stage 1 pending: all 13 selected heroes (phan, quin, van, christian, lhen, ace, ellusur, jawo, mitch, niel, angel, vhen, trudice) start a fresh match, render and move, basic combat, clean Unity runtime error log covering the tests, exact APK identity, explicit acceptance. Existing RuntimeBattleSmokeTests exercises simulation, not actual BattleView/Animator rendering. No fresh build required to finish the existing APK's device tests. No graphics changes or Stage 2 asset substitutions allowed.

## Read-only ancestry inventory (against 678862a740826d5518045f61dd7b70e85d31ecb5)

| Branch | Inspected head | Ahead / behind | Disposition |
|---|---|---:|---|
| dev/empire-premium-surfaces-20261127 | 678862a740826d5518045f61dd7b70e85d31ecb5 | 0 / 0 | Reconciliation candidate; not yet canonical |
| dev/empire-pregame-presentation-20261127 | baef37e00c5d5a5f0b61b379064fcbf2eb60de77 | 22 / 7 | Divergent; inspect pregame, HUD, match flow, animation and effects; preserve Stage 1 fix in shared files |
| dev/empire-online-ticket-integration-20261127 | 76f75c3460803f9359bfbf7462272070d31bcedf | 1 / 54 | Separate online ticket change; offline isolation and security review required |
| dev/empire-apk-preparation-20261126 | 824cf47ab746b2781d9c48a8ee09db9e029ee0d3 | 0 / 38 | Ancestor; do not reapply |
| dev/empire-unity66-compile-fix-20261125 | 2ec84fb93d7f19c6137d09a93a05a6c0a6ee8055 | 0 / 69 | Ancestor; do not reapply |
| dev/empire-image-to-3d-reconstruction-20261125 | bfac0e691a8830cb8e32db70279d0624e4469e82 | 10 / 193 | Divergent; review Sacred Stones, reconstruction tools; no MAIN/server merge |
| dev/empire-unity-integrated-apk-20261124 | 090ff1efccaaa01a2e78cb2f32abfe6f6d4ed9a7 | 11 / 195 | Divergent; compare actual gameplay/test parity, no whole-branch merge |
| dev/buklod-empire-unity-migration-20261124 | fd34a732a35349a76df1d703fe01172e54d0d59e | 9 / 193 | Divergent; overlapping Sacred Stones work; no MAIN/server merge |

GitHub compare counts are relative to common ancestry, not a count of absent features. Prefab/asset input equivalence, actual per-file content parity, remaining historical branches, unpushed local changes and final integrated DEV head are not yet reconciled. Pregame and current branches share merge base `3209ce997dc686a73063c10401cd3949d0d78ef0`; do not overwrite corrected BattleView, OfflineSessionMenu or ReviewLiveHeroPreview. Keep all branches intact. This ledger is preparatory inspection only; no merges, deployment, build, paid CI, or asset changes authorized by this record.

## Open mandatory gates

- Stage 1 runtime acceptance: PARTIAL.
- Integrated DEV source reconciliation: PARTIAL (selected recent branch ancestry only).
- Stage 2 licensed assets and manifest: NOT DONE.
- Stage 3 rig and animation acceptance: NOT DONE.
- Stage 4 look and measured mobile FPS: NOT DONE.
- Stage 5 remaining ten heroes: LOCKED pending owner approval of Stages 1–4.
- Secure remote content updater: NOT DONE; mandatory for next consolidated post-Stage-1 APK, per AGENTS.md.
- Production / online release: NOT AUTHORIZED.

Follow the nested AGENTS.md contract. Preserve existing diagnostic APK for Stage 1 verification. No native rebuild for this documentation update.


## 2026-11-28 — Owner-reported shared combat regressions

Owner reports attack button responds but heroes do not attack reliably, some skills work, minion/tower targeting is unclear, towers do not visibly attack or take damage. This reopens Stage 1 functional acceptance; the earlier screenshot evidence proves match entry only. Do not ask the owner to manually enumerate or test each hero/feature.

Scoped branch: `fix/empire-stage1-combat-20261128`, based on `6627ce15beb52ba682124e5acf2c818fe187d243`. Changes: relative touch aim from actual contact, bounded one-attack approach/queued cooldown for visible eligible targets, cancellation on movement/pause/skills/death, exact minion/structure filters, explicit protected-core/target/cooldown/skill-rejection messages, invulnerable-target filtering in offline combat, confirmed tower target/attack feedback reusing existing effects. No model, texture, scene or audio asset changes; no damage-stat buff, no range inflation, no server-authoritative rule or BP/QMP changes. Existing pregame branch has some overlapping targeting/projectile work; preserve the Stage 1 fix when later reconciling. Root causes identified in source do not prove every reported failure is resolved.

Automated regression coverage authored: all 13 basic attacks against heroes and towers, approach/cancel, minion-only targeting, protected core, tower damage, touch deadzone, skill rejection; PlayMode test loads the existing real generated review scene, starts each hero through BattleView and checks actual damage, live animation synchronization and unexpected logs, then tower combat. Full Editor/PlayMode suites via `node Tools/run-stage1-combat-qa.mjs <Unity.exe>` (no APK compilation). Fails closed on missing generated scene, source dirtiness, missing/skipped/failed tests. The new tests and Unity compile have NOT been executed in this environment; local device and exact APK identity still pending. Further issues must be batched from QA findings rather than requiring one-off user tests. Do not declare Stage 1 done or advance art work until accepted.

No production release, no paid CI, no current APK update.

## 2026-11-28 — Branch reconciliation and offline presentation source pass

- Authoritative DEV branch: `dev/empire-library-first-20261128`. Verified starting HEAD: `1e24f6a5c134a52bf703b82e5d0f9adbae8ce170`. The revision containing this entry is the source candidate for this pass.
- The latest Stage 1 combat fix, premium surfaces, APK preparation and Unity compile-fix refs are ancestors of the DEV baseline. The independent online ticket ref was already reconciled by prior DEV work. Selected pregame flow, entrance and portrait profiles, confirmed directed skill receipts and collapse logic were forward-ported from `baef37e00c5d5a5f0b61b379064fcbf2eb60de77`; the shared battle and menu files were reconciled in place. Reconstruction, older Unity APK and Unity migration refs still require fix-by-fix disposition. Unpushed Windows work remains outside this audit.
- Source checks passed: Python suites (34 tests), Node skin/envelope fixtures (10 skin, 7 envelope), 13-hero geometry/39-skill smoke, 183 generated review assets and their manifest, 36 tracked GLBs and 33 authored review input files. C# parser checked four define sets and package/assembly JSON parsed. Unity compiler, scene import and Unity fixtures were deferred by owner.
- Intake archive: `BUKLOD_Empire_Library_Intake.zip`; its generated staging manifest matched the existing pinned SHA. Installer `--verify-only` checked 103 assets without importing them. Use the owner’s archive and preparation script to reproduce the staging directory, then run `python Tools/install-library-assets.py <staged-path>` on the build checkout. Held items still require rights and mapping review.
- Isolated review source pins Unity `6000.3.29f1` and the ARM64 IL2CPP diagnostic package `org.mzbministry.buklod.empire.review`. Its generated scene and settings are separate from the production preflight, which blocked on the production-specific editor and six missing project/catalog/scene inputs in this checkout. Build trust is absent as expected until real hosting, public signing trust and Android version are configured. The hosted match service and its durable isolated storage/configuration are also outstanding.
- Status: PARTIAL DEV source. No RC, APK, OTA, online deployment, or MAIN/BP/QMP change.

## 2026-11-28 — Facial motion and basic attack trails

DEV follows `7d9f266131b110af3e909f9314a96883ed95cbcd`. Reused isolated pregame implementations for the 13-hero blink rig and hand-bound basic attack traces. Verified exported full-detail and LOD skin data for both eye joints on every hero. Editor animation import, playback, visual quality, and device impact remain deferred. The existing startup logo remains wired to the offline review startup. No APK, host or live deployment.

## 2026-11-28 — Authored structure destruction

Baseline `37a979979df881a01c1423d62d43047ae1df5905`. Forward-ported the pregame branch fragment partitioner as separately generated review-only collapse prefabs for authored Lux and Tenebra cores and towers. Runtime selects the fragments by exact source prefab, preserves fog and retirement limits, and falls back to root collapse for remote replacements. Static updater component restrictions are preserved. Six changed C# files parsed and 33 authored input checks passed. Unity fragment generation and playback deferred. The production preflight remains blocked on seven production inputs. No build or deployment.

## 2026-11-28 — Update receipt recovery and historical branch inventory

At baseline `2cadc8fa9b08326ffa1ccde2c16f0e59211a63fa`, exact blob matches among project paths changed by each historical branch were ticket 2/3, reconstruction 13/17, integrated APK 15/38, and migration 10/14. The older integrated APK branch's BattleWorldObjects.cs is the only absent path in that comparison. These counts distinguish exact source parity from paths requiring semantic comparison. No historical branch was merged wholesale.

The updater can recover a corrupt same-revision receipt without replacing a valid signed revision. Receipt publication still follows full bundle hash verification. Authoring coverage includes invalid cache recovery, exact retry, conflicting signed revision rejection, and staging file cleanup. Unity test execution remains deferred.

## 2026-11-28 — Jungle hazard animation source

Original key poses cover Demon movement, attack, hit and death and Snake hit and death. The established CC0 source clips remain in use. The review scene composer generates fixed-path Unity clips and both hazards receive their existing movement and confirmed attack signals. No damage, health, death or reward mechanics were changed. The GLB binding regression and changed-file C# syntax checks passed. No engine playback, APK or deployment.

## 2026-11-28 — Hazard import acceptance gate

Standalone review preflight now validates both Jungle Hazard Animator controllers, two motion blend clips, required attack/hit/death transitions, and weighted-bone binding for original pose tracks. Python asset and source-contract fixtures passed. Unity import and motion-gate execution remain deferred. No build or deployment.

## 2026-11-28 — Offline army, field loot and warehouse source integration

Reconciled source candidate from authoritative DEV `c181ac5fd3e9d349fb60173b4cce6aab6ce35dfd` and army/loot feature `d8102bdd3de43841a460723c1f185a80eb91e52d`. Preserves the independently committed textured causeways. Distinct paid soldier commands and map-dependent creature contracts, fog-checked tactical waypoints and construction sites, manual field pickups, named rarity labels, 20-item backpack, 48-item local device warehouse, equipment swapping and duplicate-item tier forging are implemented in source. Persistent warehouse is offline-only and device-local; withdrawn items are match-local. No BP/QMP or online protocol changes authorized. Added focused NUnit regression tests; Unity EditMode, PlayMode, APK and visual acceptance remain unexecuted. No production or APK release.

## 2026-11-28 — Screenshot-directed item art and formations (source candidate)

Adds ten pinned Quaternius CC0 RPG and medieval weapon GLBs, URP capture of actual item models for inventory icons, catalog-based 3D relic drops, equipment slots around the hero, paid army line/wedge/column placement and combat feedback. Asset source URLs, names, hashes and paths are recorded in Tools/AssetCandidates/LibraryFirst/manifest.json. Boots artwork is not supplied by these packs; existing generic relic presentation remains for that slot pending a properly licensed imported model. Source only: Unity import/capture, compilation, visual parity, performance and device acceptance unverified. No APK or production release. Existing authority and stage gates remain.

## 2026-11-28 — Offline treasure cache behavior

Added player boss cache pickup, backpack OPEN action which consumes one cache and spawns a real equipment relic plus village-gold pickup on the battlefield, with ground capacity/ownership checks and no authoritative cache identifiers or BP/QMP effect. Added direct BAG access and item-model selection for health/mana field pickups. Added NUnit regression for single consumption and real ground items; not executed in this session.

## 2026-11-28 — Premium inventory and battlefield presentation source pass

Baseline `6c073b835d79a73429a49b7ed628f17fd7bf9cad` retains the authored item-art catalog, treasure cache, group formations and direct backpack access. Uses existing menu sprite assets with metallic inset frame, live equipped hero preview in inventory, contextual item stat tooltip, direct HP/MP potion controls tied to the actual backpack and recovery, loot spawn pulse and fog-safe minimap drop markers. No replacement meshes, paid assets, online rules, MAIN or production changes. Added quick-potion regression test; source candidate only pending Unity compilation and device acceptance. The reference images remain design benchmarks, not evidence of visual parity.

## 2026-11-28 — Consolidated terrain, village, army and warehouse DEV pass

Merged terrain source e1db45acbbaffe5130612fb1aed7d333d3217d52 into feature head abb89010b73f62b0ee793199b977e89868488b77 with exact riverbed, causeway, authored brush and terrain gate assets, retaining legacy concealment on non-sculpted/authoritative matches. Added 12 faction building icon captures from pinned actual prefabs, dependency checks, construction progress labels, minimap paths and valid map placement checks. Reserved all offline paid troop exits before spawning; rejected off-navmesh formation targets; stale warehouse snapshots cannot overwrite new saves. Existing treasure, item art, potion and hero preview retained. Two new NUnit tests authored; Unity compilation, import, render, performance and device acceptance unexecuted. The construction mesh remains a progressive scale preview rather than separate scaffolding models; boots/remaining new art and online integration require separate verified assets/acceptance. No paid CI, APK, production or MAIN mutation.

## 2026-11-28 — Live battlefield tactical input follow-through

Adds explicit GROUP / UNIT / BUILD order mode in offline HUD, direct friendly paid soldier screen selection and ground projection, short-touch acceptance with movement/skill precedence, cancellation on pause/new match, and existing simulation validations for every command. Added one NUnit touch-zone test; not executed. Construction thumbnail capture now explicitly square. No authoritative input protocol, BP/QMP or MAIN changes. New mode is source-only pending real touch and Unity verification.

## 2026-11-28 — RTS explicit attacks and construction presentation follow-through

Continues integrated DEV a4e47d68a6bb2e4fa6e411634ed3f96ae469c3d9. Paid player-controlled soldiers can receive explicit visible enemy unit, village worker or building attack orders directly from the battlefield; standard minions retain their normal worker protection and lane targeting. Orders cancel on loss of target visibility, replacement commands or invalid target. Formation placement tries narrower valid spacing or column fallback before rejecting; no partial command. Construction uses actual full-scale authored building geometry emerging from the site instead of vertically squashing the model, with actual progression stage labels. This is not separate authored scaffolding geometry. Added a focused ownership/target regression test; Unity compile, rendering and play tests pending. Existing authority boundary and no-release gates retained. No new third-party asset substitution or production mutation.

## 2026-11-28 — Hero role assignment and release classification

Native DEV role profiles for all 13 canonical IDs (Elesur uses existing `ellusur` ID); role text in hero cards, profiles, lobby and lock-in; offline bot temperament mapped to role; proximity-only +10% construction (Elesur), harvest (Vhen), and paid troop strength (Phan/Christian, nonstacking). Existing skill IDs, stats, Sacred Stones, server-authoritative rules, save identities and MAIN remain unchanged. Full bespoke role skill rework, creature-specific summons, exclusive equipment and final balance acceptance remain pending; current Quin/Mitch kits retain ranged attacks. Two NUnit tests authored; Unity compile/runtime not executed. Release requirement: include native changes in next consolidated Empire APK candidate; current empire-content-v2 signed OTA admits only audio/static visuals, not native gameplay. Do not widen OTA allowlist or claim installed clients receive roles until compatible APK rollout and verified device acceptance. No production or OTA publication from this source commit.

## 2026-11-28 — OTA preparation and native compatibility gate

Continues integrated source e7eb7e0d1c32d9aa18113c3bff3f7f7f54bbd959. Added local-only native acceptance receipt, exact APK/trust hash and Git ancestry/diff checks, guarded Unity export provenance and mandatory sign-time revalidation for the isolated review package. Ten Python fixture tests executed locally against the guard (not Unity or real APK evidence). No native runtime or content ABI changes in this pass. Current gameplay changes require a new accepted base APK; v2 OTA remains 49 audio and 17 decorative static slots only. Actual 13-hero authored roster, pinned trust, hosted origin, signed revision, Unity acceptance and device proof are missing/unverified. No private key, bundle export, hosted revision, APK or production mutation.

Reconciled with independently committed hero role assignment 794a267bf7cb4f7af97bbfe38f40a34abac5c262; no role or gameplay files overwritten. The guard rejects this additional native role logic for OTA-only rollout as well.

## 2026-11-28 — First signed review revision readiness

Continues 67f8d5da6eb3fdce8f1c7b8b9a10a6c35b5499c3. Resolves the circular requirement that a verified updater was required before signing its first real test revision: explicit isolated review bootstrap mode, exact pinned /empire-review/ HTTPS origin, unchanged native APK signature/device gates, mode-bound export proof, local signed-release proof and ordinary signing still requiring actual updater acceptance. Native ValidateOnly now also verifies Android support, public trust, review catalog and updater component. Local Python guard fixtures: 13/13 passed (not real APK or Unity evidence). No trust keys generated, no APK built, no signed bundle exported or hosted. Actual authored roster, build workspace, device and hosting evidence remain mandatory blockers.

## 2026-11-28 — Owner-directed consolidated Empire release inclusion

**Required inclusion, not release approval.** Use the current cumulative DEV branch `dev/empire-library-first-20261128` (reconciliation baseline `e1db45acbbaffe5130612fb1aed7d333d3217d52`), not a prior APK or older branch. Preserve subsequent verified changes and reconcile any divergent fixes before cutting one consolidated candidate. Include the complete authored character roster, attack/skill/reaction animation improvements and Genesis Rift blueprint battlefield, including curved routes, physically navigable riverbed, bridge crossings, authored jungle and concealment, textured cliffs and terrain, and corresponding minimap. Recent scoped commits include `c288a788ccc485bacc73f23f86abf78ad481c119` (private practice candidates; not distributable), `d056fe9f5970cad24dc8a15a15425549d5fbe0e1` (combat choreography), `c181ac5fd3e9d349fb60173b4cce6aab6ce35dfd` (terrain UV/causeways), and `e1db45acbbaffe5130612fb1aed7d333d3217d52` (riverbed/jungle). Reconcile exact final feature parity, not merely commit presence.

The current `empire-content-v2` signed updater supports audio and limited static decorative assets only. Map topology, collision/NavMesh, rigged characters, animation controllers, shaders and C# cannot be shipped in that OTA ABI. Include these in the next verified native Empire baseline, then publish a compatible signed content OTA only for supported assets, or implement and validate a compatible new content ABI first. No remote executable code, unapproved private assets, or unsafe slot expansion. Private practice assets remain editor-only until separately rights-cleared, canonical identities approved and release gates passed.

Release gate: full source reconciliation; 13 hero assets and all action bindings; actual generated scene and navigation, bridge/river/concealment and minimap verification; Unity compilation and focused gameplay regressions; Android device acceptance and release fingerprint; exact runtime/version/public trust and signed-content verification with rollback/offline fallback. No MAIN production, BP/QMP or Genesis MAIN modification. No intermediate APK or OTA publishing solely to test a partial graphics change. Owner requests inclusion when complete; no automatic publication before these gates.

## Consolidated candidate entrypoint parity

The cloud, local and import-only entrypoints now share actual scene/catalog/NavMesh/roster/portrait/content-base validation. Cloud preparation requires valid content trust and runs the same deformation gate as local preparation; failed and superseded preparations release their roster scope. Review gameplay keeps the player's full-detail mesh and nearby visible high detail with hysteresis, allowing normal imported LOD selection elsewhere. Unity compilation and runtime verification remain outstanding; no APK or OTA published. Import-only validation deliberately does not require configured hosting trust, whereas APK paths do.

## Consolidated DEV reconciliation

Merged c8b2462acbb77279a12eab22a93922cbb459a22b with af2266445d00708f2a12c376dd5aedd3c43c4dc3 preserving RTS, hero roles, vault, OTA guard and newer actual-rig placement, equipment, updater repair and consolidated validation. Import-only ValidateOnly remains host-independent; ValidateNativeOnly requires Android and trust. Source reconciliation only, no Unity compile or release. Local untracked asset and trust files are not included or overwritten.

## Original action binding integration — DEV only

Preserves 5809b8799dd3a9cc85a1028186cb5e7d98d62500. Adds optional explicitly evidenced canonical-to-original clip mappings, distinct exact source requirements, complete pre-resolution and source rig-curve validation before generated clip mutation. Existing exact-name mode and all gear/LOD/rights/release gates retained. Owner local output reported 11 converted pairs; two supplemental originals remain on Windows, not accessible in this session. No local binaries or new roster manifest committed; no Unity execution or release. NUnit mapping regressions authored, not executed.

## Standard Fantasy outfit source intake — DEV only

Owner-inventoried CC0 archive SHA-256 c3468b18871cc8c8f05ab14df7712baf22cb9f389cbd870babf130e595187f70. Added dependency-safe, hash-pinned local intake of 12 exact Peasant/Ranger parts with shared original buffers/images/license and cache readback. Source archive unavailable to current Python runtime; no real mesh fitting, Unity verification, armor tier equivalence or build approval inferred. Existing motion, equipment, LOD and native gates unchanged. Local execution pending.

## Original garment fitting preview — DEV only

Owner local source intake passed 12/12. Added one bounded local Blender review pipeline for six bilateral original footwear/advanced pauldron mounts per hero (78 possible). Uses exact verified source/motion hashes, original material-bearing garment faces/UVs, real rig landmarks/weighted body geometry, uniform fit scaling, and separate review scene. Preserves original files and gate. Reports unavailable or ambiguous source side/material/rig/fit rather than inventing meshes; Peasant/Ranger free pack lacks a confirmed distinct base shoulder armor tier. Preview is static candidate fitting, not skinned garment retargeting, motion visual acceptance, native gear attachment or release. Python/Unity/Blender execution unavailable in chat; local runtime pending. No source-model overwrite or build.

## Outfit fitting v2 — DEV only

Owner v1 local run: 34/78 candidates, no source errors; 13 shoulder pairs, 7 advanced footwear pairs and 2 base footwear pairs blocked by generic bilateral shape-fit gate. Retain v1 preview and original fitting path; add source rest landmarks, limb-local pauldron seating, bounded axis adaptation, footprint/shaft-aware boot fitting, and exact per-side diagnostics. Permit reflection of actual unilateral pauldron geometry (not a new tier or placeholder), preserve materials/UVs. v2 output isolated; no new models/downloads, no native manifest, no visual acceptance inferred. Local Blender verification pending. Base armor remains unavailable; tall footwear requiring skinning still fails rigid candidate constraints.

## Outfit fitting v3 — DEV only

Owner V2 result 64/78; only advanced Ranger boots fail: KayKit footprint incompatibility (5 heroes) and rigid shaft length (Ace/Trudice). Added targeted stylized-boot adaptation using actual foot footprint, ankle and knee landmarks, bounded piecewise vertical mapping and smooth foot/shin weights; original geometry/materials/UVs retained. Exact V2 receipt/preview hash pinned; prior fit evidence must reproduce or new scene fails. Per-pair transaction cleanup. New skinned boots are preview candidates only; existing native gate supports rigid gear and stays closed pending explicit skinned integration and deformation review. Base armor tier remains unresolved. No native build or MAIN changes. Local Blender verification pending.

## Authored skinned footwear importer — DEV only

Owner V3 Blender receipt reported 78/78 fitting candidates. Work confirmed private binaries are inaccessible and no native roster exists in its workspace. Added opt-in skinned boot gear kinds, imported asset/weight/bindpose checks, multipart equipment roots, and body-only LOD matching plus dependency validation. Legacy rigid default and seven-pair gate remain. No new native manifest, binary integration, compile/runtime proof or release. Distinct base armor and role-specific equipment/visibility remain outstanding.

## Fitted outfit GLB assembly — DEV only

Owner local checkout confirmed 68922ce. Added isolated local binary assembly using the exact V3 packed scene and 78 fitted mounts. Exports only fitted surfaces in original model space, appends their original mesh/material buffers to existing motion GLBs, reuses existing joints, reconstructs and checks V3 boot weights, preserves original node indices, meshes, animation records and raw buffer bytes, and copies unchanged LODs. Native roster manifest remains absent until distinct base armor and weapon/shield/jewel tiers plus visibility/evolution requirements are complete. Blender execution and Unity import not verified in chat. No build or MAIN change.

## V3 fitted outfit integration weight validation correction — DEV only

Owner run stopped at `Missing actual V3 weights`. The V3 preview builder copies evaluated source mesh deform layers before appending the target foot and shin groups; the integration had incorrectly required exactly two total group names. Corrected the importer to identify the two appended groups in order (including Blender numeric suffixes), verify the existing V3 armature modifier and both normalized target weights per vertex against the original anatomical calculation, and exclude inherited donor influences from static surface export. Added positive/negative self-tests and precise per-object diagnostics. Exact original V3 receipt/scene, original GLBs and native release gate remain unchanged. Actual local group layout and execution remain pending; no fitting rerun or APK.

## Authored equipment evolution visibility — DEV only

Owner local output verified 78/78 fitted mounts appended to 13 GLBs at 7a48bb4. Existing ReviewEquipmentVisual overlaid base and advanced tiers and scaled fitted meshes, which risks duplicate geometry and clipping. Added authored-only exclusive tier replacement, no fit scaling, explicit two-handed shield suppression and exact original-prop visibility mapping/validation for runtime and selection previews. Legacy generated trim behavior and equipment statistics remain unchanged. Base armor source and remaining role-specific gear binaries still missing from native roster; local Unity compile/runtime verification pending. No production change.

## Distinct base armor integration — DEV only

Owner supplied shoulder_pads.glb and shoulder_pads.zip after verified 78/78 V3 outfit assembly. Aelcrit source page confirms CC BY 4.0 and 792 triangles. Chat binary access failed; new local assembly verifies actual downloaded GLB structure and published triangle count, records source/archive hashes and attribution, extracts an unambiguous bilateral pair or reflects a connected unilateral pad, fits against actual V3 advanced shoulder envelopes with bounded scaling, and appends 26 rigid mounts while preserving all prior GLB buffers, animation records and exact LOD files. No fitting rerun or native manifest. Local execution and visual approval pending; weapons, shields, jewels and final roster remain open.

## Remaining combat equipment geometry — DEV only

Owner verified 26/26 distinct base armor mounts and 104 cumulative outfit mounts. Pinned the exact 23-asset CC0 gear receipt supplied by owner, including original/converted SHA-256 and license references. Added isolated per-hero GLB assembly using existing gear binaries and actual rest-rig anchors, same-rig authored grip transfer and explicit cross-rig/envelope candidates. Preserve all original buffers, animation bindings and LODs; no re-download or repeated outfit fitting. Enumerates original rigid prop review candidates and records role/clip discrepancies rather than silently declaring compatible motion. Partial hero outputs are retained; no native manifest or release approval. Local Blender run, original prop review, exact grip/clipping and Unity verification are still required.

## Combat gear input location correction — DEV only

Owner self-test passed, but local receipt relative path `originals/kaykit_knight_1h_sword.glb` was not present under the gear receipt directory. Resolve existing binaries across the private authored gear stage and the previously used local EmpireGearStage folder by exact pinned SHA-256 (including relocated/renamed copies); retain original and converted hash checks, local license evidence, path containment, and report every missing input in one run. Added resolver regression cases for relocated files, wrong hash and path traversal. No original source modification, re-download, repeat outfit assembly, or release. Actual local file availability remains to be verified.

## Combat gear original coordinate recovery — DEV only

Owner V1 receipt shows 34/78 combat mount candidates (138/182 cumulative); all 44 blocked by the staged-vs-original coordinate comparison. V2 preserves every V1 successful mount, verifies each prior full/LOD hash and original base buffer prefix, and appends only the missing slots. Rather than assume an exported isolated GLB retains original node-local coordinates, extract the actual named rigid primitive from the SHA-256-pinned original KayKit character donor, preserving exact geometry/accessors/materials and authored node transform applied once. The staged asset hashes and license checks remain mandatory. V1 outputs are untouched; V2 remains a geometry candidate pending local execution, motion/visual review and Unity acceptance. No native gate opened.

## Native geometry diagnostic after 182/182 assembly — DEV only

Owner terminal confirmed 78/78 combat geometry candidates and all 13 heroes, preserving 104 previous mounts. Added isolated local Unity batch diagnostic that verifies V2 hashes, assembles exact seven tier pairs per hero and explicit original-prop mappings, imports full/LOD, validates actual rig paths, 12 clips/hero, LOD binding, skinned boot and rigid multipart geometry, exclusive tier visibility and sampled deformation. Original default props are diagnostic selections matching existing clips; role/stance compatibility and visual acceptance are not asserted. No APK, main/catalog mutation or production manifest. Diagnostic scope cannot authorize build source or dependencies. Runtime execution pending.

## Native diagnostic compilation unblock — DEV only

Owner Unity 6000.3.29f1 confirmed input validation for all 13 heroes, 182 mounts and 156 bindings. Compiler stopped before diagnostic execution with CS0136 in SculptedRiftComposer.cs line 276: an inner cover-region variable shadowed the existing cover geometry local. Rename only the inner variable and its three member references; all terrain/foliage positions and gameplay rules unchanged. Review runner now prints deduplicated C# compiler errors when no diagnostic receipt exists. Local recompilation and actual diagnostic still pending; no player build or production approval.

## Source completion pass — native roster and HUD reliability (DEV; actual verification deferred by owner)

Preserve all 182 owner-verified geometry candidates. Fix hand alias recognition for actual KayKit and Quaternius rigs; authored Jawo uses its V2 left-grip hand for trails. Normalize only body skins, excluding independent footwear mounts. Original two-handed props suppress offhand shield even when no new weapon is equipped; exact manifest flags and preview/runtime parity remain explicit. Remove per-frame original-prop delegate allocation. Validate normal placement, trail binding and original prop visibility in the existing isolated native diagnostic. Harden local control layout input and zoom; expose reversible mirror policy without changing gameplay. No runtime tests, build, approval manifest, paid CI or online/MAIN mutation. Remaining artistic/animation compatibility, online hosting and authoritative progression require separate implementation/acceptance.

## Cumulative tactical, economy and presentation reconciliation — DEV only

Integrated standalone Empire change set from cfcc28f8658f20fad13d8e24e6a168d8b6238c62, common ancestor 69a213c6892530d1445b579e6e8303653ac49404. Explicitly reconciled three overlaps: terrain retains CS0136 correction and bridge/contrast improvements; controls retain finite guards and 30/60 FPS, mirror and reset; gear retains original two-handed suppression and instance material accents. Other branch changes retain exact blobs, existing audio, metadata, attributed OFL-1.1 fonts (not CC0 art; strict art-license acceptance remains open), resource integrity and rematch guard, offline unit death rewards, resource caches, manual creature contracts, aim guides, fog-safe bounded tactical feedback, construction progress and team alerts. Preserved all 11 native-only blobs and the release ledger, including 182-mount candidate assembly and private diagnostic/build separation. Added focused tests for original two-handed visibility and real rig hand aliases. Actual Unity/device verification deferred by owner. No build, deployment, MAIN or authoritative BP/QMP mutation. Online hosting, production acceptance and role-specific choreography remain open.

## Authored combat stance source correction — DEV, actual verification deferred

Preserves 156 canonical action bindings and V2 geometry. Four exact original KayKit clip variants are bound into authored Animator controllers: Mitch one-hand/advanced crossbow, Niel melee, Christian base one-hand axe. Offline attack dispatch uses visible equipment tier and clears stale variant triggers on attack, skill and death; legacy paths remain canonical. The diagnostic defaults select the correct original crossbow/knife for Mitch/Niel, and isolated diagnostic plus full native motion gate validate the extra clips. No combat authority, ranges, cooldown, item ownership, MAIN or online changes. Focused NUnit cases authored, not executed. Remaining cross-rig choreography, actual visual acceptance, native approval and online hosting still open. No APK or deployment.

## Cross-rig authored stance source extension — DEV, actual execution deferred

Recovered the exact owner-used motion retarget helper (previously generated 29 accepted candidate bindings) into tracked source. V3 role-motion stage adds eight candidate action clips for seven Quaternius heroes using only the already hash-pinned KayKit donors and existing rig landmarks. Original V2 geometry, skins, all 182 mounts, 156 canonical motion records, LOD bytes and prior outputs are preserved. The existing native diagnostic preparation automatically stages the role-motion variants without re-downloading/refitting; source preparation can be run without Unity. Added explicit authored controller binding and equipment-tier dispatch for the extra states. Role casting/strike choreography, particularly Jawo's left/right bow grip and Ellusur's hammer versus ranged kit, remains visual/semantic acceptance work; no proof of clipping or behavior. No native approval manifest, actual run, APK, paid CI or MAIN/BP/QMP mutation. Tests authored, not run.

## 2026-11-30 — Arena native APK preparation (DEV)

Cumulative base `04d09f12b129725dbde7eade45fc5ac8b381003d` already contains the sculpted terrain, tactical/economy, controls and presentation changes. Forward-ported the rigid LOD correspondence from `2761e4e` to the authored importer shared by diagnostics and APK scene composition. Unmapped rigid surfaces must correspond to a unique full-rig mesh renderer at the exact path and agree on submesh/material counts. Legacy handling and body skin/bone checks remain intact. Added focused matching coverage.

Owner's Unity 6000.3.29f1 diagnostic output: 13/13 heroes, with 182 mounts and 156 bindings on the earlier diagnostic line. The newer role-motion stage and cumulative APK scene have not been imported or built with this revision. Separate Unity gameplay runtime verification skipped at owner direction. The diagnostic receipt does not supply the required private authored roster manifest or certify a release.

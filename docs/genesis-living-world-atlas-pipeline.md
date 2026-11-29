# Genesis 2.5D character render pipeline — DEV
Reuse only exact rights-cleared Empire source meshes and original action clips. Neither the private roster contract nor review-only asset inventory is blanket approval for MAIN redistribution.

## Local input
Keep a private input directory outside Git. Place the actual GLBs and license and identity evidence files under that directory. Use the following input shape for each asset. The sample is a schema illustration only, not an approval or a usable manifest:
```json
{"schemaVersion":1,"assets":[{"id":"phan","role":"hero","file":"full/phan.glb","sha256":"<actual SHA256>","author":"<actual author>","sourceUrl":"<original HTTPS URL>","license":"CC0-1.0","mainRedistributionApproved":false,"licenseEvidence":"licenses/phan.txt","licenseEvidenceSha256":"<actual SHA256>","identityEvidence":"identity/phan.txt","identityEvidenceSha256":"<actual SHA256>","clips":{"idle":"<exact GLB clip>","walk":"<exact GLB clip>"},"visibleNodes":["<exact approved mesh node>"],"frontYaw":0}]}
```
Set redistribution approval only after evidence covers derivative sprites in monetized MAIN. Canonical 13 hero identities must not be substituted. For role NPCs, include actual idle and walk plus applicable original work/harvest/build/graze clips. Audit imported gear visibility explicitly; no assumed duplicate-free equipment. frontYaw is a reviewed model-specific coordinate, not a universal default.

## Commands (no Unity build)

Discover actual local files, clip names, mesh nodes and hashes without granting redistribution rights:

```bash
python3 scripts/genesis-living-world-atlas.py --inventory /absolute/Empire/Tools/ReviewOutput > /absolute/private/atlas-inventory.json
```

Only scan the intended asset folder; report stays outside the repository. Use existing rights/identity receipts to prepare the approved input manifest; do not mark arbitrary discovered files approved.
```bash
python3 tests/test_genesis_living_world_atlas.py
python3 scripts/genesis-living-world-atlas.py --check --manifest /absolute/private/manifest.json
blender --background --factory-startup --python-exit-code 1 --python scripts/genesis-living-world-atlas.py -- --manifest /absolute/private/manifest.json --output /absolute/private/new-atlas-output
```
Windows Blender can use Windows paths for both script and manifest. Output must be fresh and outside Git. The renderer selects exact imported tracks, uses original materials, renders eight actual poses per clip and two distinct camera views, keeps camera framing consistent across each direction's clips, rejects missing/blank/clipped/identical motion frames, assembles transparent 4x2 PNGs, and records source/output SHA-256 and provenance. One render batch only; a failed run is not a completed registry.

Inspect every atlas for correct identity, original equipment visibility, foot anchoring/root motion, loop seam, alpha and direction, style parity and readability at dashboard scale. Clip sampling is not a locomotion retargeter. The source NLA import naming must match exactly; diagnose mismatch rather than rename unsupported clips. Render outputs are candidates, not runtime-approved or bundled. Final sprite optimization, asset size gate, credit notices and app actor bindings must follow actual visual approval. The renderer has not executed in the chat environment.

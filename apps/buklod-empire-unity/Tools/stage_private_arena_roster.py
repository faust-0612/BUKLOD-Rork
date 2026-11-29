#!/usr/bin/env python3
"""Stage private Arena APK inputs from the existing hash-checked role-motion roster."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
from urllib.parse import urlsplit

EVIDENCE_FIELDS = ("author", "sourceUrl", "license", "licenseEvidence", "identityEvidence", "motionEvidence")


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def manifest_rows(rows, evidence):
    ids = {row["id"] for row in rows}
    if len(rows) != 13 or len(ids) != 13 or ids != set(evidence):
        raise ValueError("Provenance must cover exactly the 13 prepared hero IDs")
    result = []
    for row in rows:
        hero = row["id"]
        entry = evidence[hero]
        if not isinstance(entry, dict) or any(
            not isinstance(entry.get(key), str) or not entry[key].strip() for key in EVIDENCE_FIELDS
        ):
            raise ValueError(f"{hero}: incomplete license, identity or motion evidence")
        url = urlsplit(entry["sourceUrl"])
        if url.scheme != "https" or not url.hostname or url.username is not None:
            raise ValueError(f"{hero}: sourceUrl must be an HTTPS asset source")
        if entry["license"] not in ("CC0-1.0", "CC-BY-4.0"):
            raise ValueError(f"{hero}: unsupported license")
        if entry["motionEvidence"].startswith("GEOMETRY DIAGNOSTIC ONLY"):
            raise ValueError(f"{hero}: cite actual motion source evidence")
        result.append({**row, **{key: entry[key] for key in EVIDENCE_FIELDS}})
    return result


def stage(source, target, rows):
    if target.exists():
        raise FileExistsError(f"Existing roster preserved: {target}")
    with tempfile.TemporaryDirectory(prefix=".authored-roster-", dir=target.parent) as scratch:
        pending = Path(scratch) / "roster"
        for kind, baseline in (("full", "heroes"), ("lod", "hero-lod")):
            (pending / kind).mkdir(parents=True)
            for row in rows:
                hero = row["id"]
                expected = row[kind + "Sha256"]
                original = source / hero / (kind + ".glb")
                legacy = target.parent / baseline / (hero + ".glb")
                if digest(legacy) == expected:
                    raise ValueError(f"{hero}/{kind}: matches legacy baseline")
                copied = pending / kind / (hero + ".glb")
                shutil.copyfile(original, copied)
                if digest(copied) != expected:
                    raise ValueError(f"{hero}/{kind}: staged hash mismatch")
        (pending / "manifest.json").write_text(
            json.dumps({"status": "AUTHORED_ROSTER_PRIVATE_CANDIDATE", "heroes": rows}, indent=2) + "\n",
            encoding="utf-8",
        )
        pending.rename(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--provenance", type=Path, required=True,
                        help="JSON object keyed by hero ID with: " + ", ".join(EVIDENCE_FIELDS))
    args = parser.parse_args()

    import review_native_roster as review

    evidence = json.loads(args.provenance.read_text(encoding="utf-8-sig"))
    review_dir = review.prepare(args.project.resolve())
    inputs = review.read(review_dir / "input.json")
    source = review_dir.parent / review.SOURCE
    if inputs["sourceReceiptSha256"] != digest(source / "receipt.json"):
        raise ValueError("Role-motion receipt changed during preparation")
    rows = manifest_rows(inputs["heroes"], evidence)
    target = review_dir.parent / "authored-roster"
    stage(source, target, rows)
    print(f"ARENA_PRIVATE_ROSTER_STAGED: {target / 'manifest.json'}")


if __name__ == "__main__":
    main()

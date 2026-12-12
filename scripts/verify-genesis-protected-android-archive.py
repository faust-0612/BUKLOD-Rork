"""Verify an immutable GitHub Actions Android-only export and safely unpack it."""
import hashlib
import json
import os
import re
import stat
import sys
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(archive, destination, source_sha, bundle_sha):
    require(re.fullmatch(r"[a-f0-9]{40}", source_sha), "Invalid source SHA")
    require(re.fullmatch(r"[a-f0-9]{64}", bundle_sha), "Invalid bundle digest")
    with ZipFile(archive) as z:
        entries = z.infolist()
        require(1 <= len(entries) <= 1800, "Invalid ZIP entry count")
        require(len({i.filename for i in entries}) == len(entries), "Duplicate ZIP entry")
        require(sum(i.file_size for i in entries) < 600 * 1024 * 1024, "Expanded archive too large")
        for item in entries:
            p = PurePosixPath(item.filename)
            require(not p.is_absolute() and '..' not in p.parts and '\\' not in item.filename
                    and not stat.S_ISLNK(item.external_attr >> 16), "Unsafe ZIP entry")
        rec = json.loads(z.read("genesis-consolidated-export.json"))
        require(rec.get("sha") == source_sha and rec.get("scope") == "main-android-qa-only"
                and rec.get("package") == "org.mzbministry.buklod"
                and rec.get("runtime") == "2.0.6-genesis-production-rc"
                and rec.get("publicationAuthorized") is False, "Not the bound Android QA source")
        require(all(rec["flags"].get(x) == "true" for x in (
            "EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED", "EXPO_PUBLIC_SALIKSIK_ENABLED")), "Required feature flags absent")
        meta = json.loads(z.read("metadata.json"))["fileMetadata"]
        require(set(meta) == {"android"}, "Export must contain Android only")
        platform = meta["android"]
        bundle = platform["bundle"]
        require(bundle == rec["bundle"] and re.fullmatch(r"_expo/static/js/android/[\w.-]+\.hbc", bundle),
                "Unexpected entry bundle")
        require(hashlib.sha256(z.read(bundle)).hexdigest() == rec.get("bundleSha256") == bundle_sha,
                "Android bundle hash mismatch")
        asset_paths = {asset["path"] for asset in platform["assets"]}
        require(0 < len(asset_paths) <= 1800, "Unexpected Android asset count")
        for path in asset_paths:
            require(path.startswith(("assets/", "www.bundle/")) and z.getinfo(path).file_size > 0,
                    "Unexpected or empty referenced asset")
        # Only export inputs are copied, not unrelated GitHub artifact members.
        os.mkdir(destination, 0o700)
        for name in sorted(asset_paths | {bundle, "metadata.json"}):
            target = Path(destination, *PurePosixPath(name).parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(name) as source, target.open("xb") as output:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    output.write(chunk)


if __name__ == "__main__":
    require(len(sys.argv) == 5, "Expected archive, destination, source SHA, bundle digest")
    verify(*sys.argv[1:])

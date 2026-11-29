#!/usr/bin/env python3
"""Pinned, read-only source intake for the Standard Fantasy outfits.
Stages original dependency-complete glTF parts; never changes hero candidates,
manufactures rigid armor, writes the native manifest, or runs a build.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import tempfile
from urllib.parse import unquote, urlsplit
import zipfile

PIN = "c3468b18871cc8c8f05ab14df7712baf22cb9f389cbd870babf130e595187f70"
ARCHIVE = "Modular Character Outfits - Fantasy[Standard].zip"
PREFIX = "Modular Character Outfits - Fantasy[Standard]/Exports/glTF (Godot-Unreal)/Modular Parts/"
LICENSE = "Modular Character Outfits - Fantasy[Standard]/License_Standard.txt"
AUTHOR_URL = "https://quaternius.itch.io/modular-character-outfits-fantasy"
HEROES = set("phan quin van christian lhen ace ellusur jawo mitch niel angel vhen trudice".split())
PARTS = tuple(
    f"{sex}_{part}.gltf"
    for sex in ("Female", "Male")
    for part in ("Peasant_Arms", "Peasant_Body", "Peasant_Feet",
                 "Ranger_Body", "Ranger_Feet" if sex == "Female" else "Ranger_Feet_Boots",
                 "Ranger_Acc_Pauldrons" if sex == "Female" else "Ranger_Acc_Pauldron")
)

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def dependency(uri):
    if not isinstance(uri, str):
        raise ValueError("Invalid glTF URI")
    if uri.startswith("data:"):
        return None
    parsed = urlsplit(uri)
    name = unquote(parsed.path)
    if (parsed.scheme or parsed.netloc or parsed.query or parsed.fragment or
        not name or name in (".", "..") or "/" in name or "\\" in name or
        ":" in name or any(ord(ch) < 32 for ch in name)):
        raise ValueError("Unsafe or nonlocal glTF dependency: " + uri)
    return name

def dependencies(doc):
    names = set()
    for key in ("buffers", "images"):
        for entry in doc.get(key, []):
            if "uri" in entry:
                dep = dependency(entry["uri"])
                if dep:
                    names.add(dep)
            elif key == "buffers" or "bufferView" not in entry:
                raise ValueError("Missing glTF buffer/image source")
    return names

def verify_staged(folder):
    receipt = json.loads((folder / "receipt.json").read_text(encoding="utf-8"))
    if receipt["archiveSha256"] != PIN or receipt["status"] != "ORIGINAL_OUTFIT_PARTS_STAGED_NOT_FITTED":
        raise RuntimeError("Unexpected staged outfit receipt")
    if set(receipt["parts"]) != set(PARTS):
        raise RuntimeError("Incomplete outfit part set")
    for name, sha in receipt["files"].items():
        if dependency(name) != name or digest(folder / name) != sha:
            raise RuntimeError("Changed staged source: " + name)
    return receipt

def read_limited(z, name, limit=64 * 1024 * 1024):
    info = z.getinfo(name)
    if info.is_dir() or info.file_size <= 0 or info.file_size > limit:
        raise ValueError("Unexpected file size: " + name)
    return z.read(info)

def stage(archive, target):
    if digest(archive) != PIN:
        raise RuntimeError("ZIP hash mismatch; expected exact owner-inventoried Standard pack")
    if target.exists():
        receipt = verify_staged(target)
        print("OUTFIT_SOURCE_CACHE_VERIFIED:", len(receipt["parts"]), flush=True)
        return receipt
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".outfit-intake-", dir=target.parent) as tmp:
        out = Path(tmp) / "ready"
        out.mkdir()
        with zipfile.ZipFile(archive) as z:
            names = z.namelist()
            if len(names) != len(set(names)):
                raise RuntimeError("Duplicate ZIP paths")
            license_bytes = read_limited(z, LICENSE, 100000)
            license_text = license_bytes.decode("utf-8-sig")
            if not all(s in license_text for s in ("CC0 1.0 Universal", "@Quaternius", "Standard".lower())):
                # The original license uses lowercase 'standard'.
                if not ("CC0 1.0 Universal" in license_text and "@Quaternius" in license_text and "standard" in license_text.lower()):
                    raise RuntimeError("Unverified original license")
            (out / "License_Standard.txt").write_bytes(license_bytes)
            parts, files = {}, {"License_Standard.txt": digest(out / "License_Standard.txt")}
            for filename in PARTS:
                data = read_limited(z, PREFIX + filename, 4 * 1024 * 1024)
                doc = json.loads(data.decode("utf-8-sig"))
                if doc.get("asset", {}).get("version") != "2.0" or not doc.get("meshes") or not doc.get("nodes"):
                    raise RuntimeError("Not an original glTF 2.0 mesh: " + filename)
                deps = dependencies(doc)
                (out / filename).write_bytes(data)
                files[filename] = digest(out / filename)
                for dep in sorted(deps):
                    if dep not in files:
                        (out / dep).write_bytes(read_limited(z, PREFIX + dep))
                        files[dep] = digest(out / dep)
                for buffer in doc.get("buffers", []):
                    dep = dependency(buffer["uri"])
                    if dep and (out / dep).stat().st_size < buffer["byteLength"]:
                        raise RuntimeError("Truncated buffer: " + dep)
                parts[filename] = {
                    "sha256": files[filename], "dependencies": sorted(deps),
                    "meshes": len(doc["meshes"]), "skins": len(doc.get("skins", [])),
                    "materials": [x.get("name", "") for x in doc.get("materials", [])],
                    "jointNames": sorted({doc["nodes"][j].get("name", "") for skin in doc.get("skins", []) for j in skin["joints"]}),
                    "sourcePath": PREFIX + filename
                }
                print("ORIGINAL_OUTFIT_PART_STAGED:", filename, "skins", parts[filename]["skins"], flush=True)
        receipt = {"status": "ORIGINAL_OUTFIT_PARTS_STAGED_NOT_FITTED",
                   "author": "Quaternius", "sourceUrl": AUTHOR_URL, "license": "CC0-1.0",
                   "archiveSha256": PIN, "parts": parts, "files": files,
                   "nativeGateOpened": False, "heroFilesMutated": False}
        (out / "receipt.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
        verify_staged(out)
        os.rename(out, target)
    return verify_staged(target)

def self_test():
    for name in ("T_Peasant_BaseColor.png", "Male_Peasant_Feet.bin"):
        assert dependency(name) == name
    assert dependency("data:application/octet-stream;base64,AAAA") is None
    for name in ("../x", "%2e%2e%2fx", "a/b", r"a\b", "https://x/a", "C:x", "/x", "a?x", "a#x"):
        try:
            dependency(name)
        except ValueError:
            continue
        raise AssertionError("Unsafe accepted: " + name)
    assert dependencies({"buffers":[{"uri":"a.bin"}],"images":[{"uri":"a.png"},{"bufferView":0}]}) == {"a.bin","a.png"}
    assert len(PARTS) == len(set(PARTS)) == 12
    print("OUTFIT_INTAKE_SELF_TEST_PASS")

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archive", type=Path, default=Path.home() / "Downloads" / ARCHIVE)
    p.add_argument("--project", type=Path, default=Path.home() / "BUKLOD-Empire-Local" / "apps" / "buklod-empire-unity")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args()
    if args.self_test:
        self_test()
        return
    if not (args.project / "Assets" / "Editor" / "AuthoredRosterBuildGate.cs").is_file():
        raise SystemExit("Wrong Empire project directory")
    target = args.project / "Tools" / "ReviewOutput" / "authored-outfit-sources" / PIN[:16]
    receipt = stage(args.archive, target)
    print("OUTFIT_SOURCE_STAGE_PASS:", len(receipt["parts"]), "original parts; native gate remains closed")
    print("RECEIPT:", target / "receipt.json")

if __name__ == "__main__":
    main()

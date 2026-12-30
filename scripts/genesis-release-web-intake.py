"""Materialize only the hash-verified static tree in a new private directory."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import zipfile

spec = importlib.util.spec_from_file_location("intake", Path(__file__).with_name("verify-genesis-frozen-web-artifact.py"))
intake = importlib.util.module_from_spec(spec)
spec.loader.exec_module(intake)
def materialize(directory):
    token = os.environ["GITHUB_TOKEN"]
    intake.verify_source()
    archive = directory / "candidate.zip"
    intake.download(archive, token)
    intake.require(intake.verify_archive(archive) == intake.FILE_COUNT, "Unexpected frozen file count")
    with zipfile.ZipFile(archive) as z:
        for info in z.infolist():
            if info.is_dir() or not info.filename.startswith("dist/"):
                continue
            target = directory / info.filename
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as out:
                out.write(z.read(info))
        inventory = z.read("web-rc-sha256.txt").decode().splitlines()
        print(json.dumps({line[66:]:line[:64] for line in inventory}))

if __name__ == "__main__":
    try:
        directory = Path(sys.argv[1]).resolve(strict=True)
        intake.require(directory.parent == Path.cwd() and directory.name.startswith(".genesis-host-")
                       and not any(directory.iterdir()), "Invalid scratch directory")
        materialize(directory)
    except intake.IntakeError as error:
        sys.exit("Frozen Web intake failed: " + str(error))
    except Exception as error:
        sys.exit("Frozen Web intake failed: " + type(error).__name__)

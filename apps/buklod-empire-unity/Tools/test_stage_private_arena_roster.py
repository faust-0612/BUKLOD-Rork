import tempfile
import unittest
from pathlib import Path

from stage_private_arena_roster import digest, manifest_rows, stage


class PrivateArenaRosterTests(unittest.TestCase):
    def test_provenance_requires_exact_coverage_and_supported_license(self):
        rows = [{"id": f"hero{i}"} for i in range(13)]
        entry = dict(author="Author", sourceUrl="https://example.org/model",
                     license="CC0-1.0", licenseEvidence="License file",
                     identityEvidence="Model receipt", motionEvidence="Original animation receipt")
        evidence = {row["id"]: dict(entry) for row in rows}
        self.assertEqual(len(manifest_rows(rows, evidence)), 13)
        evidence["hero0"]["license"] = "unknown"
        with self.assertRaisesRegex(ValueError, "unsupported license"):
            manifest_rows(rows, evidence)
        evidence.pop("hero0")
        with self.assertRaisesRegex(ValueError, "exactly the 13"):
            manifest_rows(rows, evidence)

    def test_staging_checks_bytes_and_preserves_existing_destination(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            source, target = root / "motion", root / "authored-roster"
            (source / "hero").mkdir(parents=True)
            row = {"id": "hero"}
            for kind, baseline in (("full", "heroes"), ("lod", "hero-lod")):
                model = source / "hero" / (kind + ".glb")
                model.write_bytes(kind.encode())
                row[kind + "Sha256"] = digest(model)
                (root / baseline).mkdir()
                (root / baseline / "hero.glb").write_bytes(b"legacy")
            model.write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "staged hash mismatch"):
                stage(source, target, [row])
            self.assertFalse(target.exists())
            model.write_bytes(b"lod")
            stage(source, target, [row])
            self.assertEqual((target / "full/hero.glb").read_bytes(), b"full")
            with self.assertRaises(FileExistsError):
                stage(source, target, [row])


if __name__ == "__main__":
    unittest.main()

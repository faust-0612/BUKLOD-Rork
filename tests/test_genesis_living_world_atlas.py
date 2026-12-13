import importlib.util
import json
import struct
import tempfile
import unittest
from pathlib import Path

P=Path(__file__).resolve().parents[1]/"scripts"/"genesis-living-world-atlas.py"
spec=importlib.util.spec_from_file_location("atlas",P)
atlas=importlib.util.module_from_spec(spec);spec.loader.exec_module(atlas)

class Preflight(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.model={"asset":{"version":"2.0"},"meshes":[{}],"skins":[{}],"nodes":[{"name":"Body","mesh":0}],
            "animations":[{"name":"Idle","channels":[{}]},{"name":"Walk","channels":[{}]}]}
        for name in ("license.txt","identity.txt"):
            (self.root/name).write_text("synthetic test only")
        self.row={"id":"phan","role":"hero","file":"hero.glb","author":"Synthetic test","sourceUrl":"https://example.invalid",
            "license":"CC0-1.0","mainRedistributionApproved":True,"licenseEvidence":"license.txt","identityEvidence":"identity.txt",
            "licenseEvidenceSha256":atlas.digest(self.root/"license.txt"),"identityEvidenceSha256":atlas.digest(self.root/"identity.txt"),
            "clips":{"idle":"Idle","walk":"Walk"},"visibleNodes":["Body"],"frontYaw":0}
        self.path=self.root/"manifest.json"
        self.write()
    def write(self):
        b=json.dumps(self.model).encode()
        b+=b" "*((-len(b))%4)
        f=self.root/"hero.glb";f.write_bytes(struct.pack("<4sII",b"glTF",2,20+len(b))+struct.pack("<I4s",len(b),b"JSON")+b)
        self.row["sha256"]=atlas.digest(f)
        self.path.write_text(json.dumps({"schemaVersion":1,"assets":[self.row]}))
    def test_valid_metadata(self):
        self.assertEqual(len(atlas.validate_manifest(self.path)),1)
    def test_inventory_never_approves(self):
        report=atlas.inspect_inputs([self.root])
        self.assertEqual(report["status"],"DISCOVERY_ONLY_NOT_APPROVED")
        self.assertEqual(len(report["assets"]),1)
        self.assertEqual(report["assets"][0]["animations"],["Idle","Walk"])
        self.assertIs(report["assets"][0]["mainRedistributionApproved"],False)
    def test_no_redistribution(self):
        self.row["mainRedistributionApproved"]=False;self.write()
        with self.assertRaisesRegex(ValueError,"redistribution"):atlas.validate_manifest(self.path)
    def test_missing_clip(self):
        self.row["clips"]["walk"]="Missing";self.write()
        with self.assertRaisesRegex(ValueError,"exact clip"):atlas.validate_manifest(self.path)
    def test_external_resource(self):
        self.model["images"]=[{"uri":"https://example.invalid/image.png"}];self.write()
        with self.assertRaisesRegex(ValueError,"External"):atlas.validate_manifest(self.path)
    def test_duplicate_node(self):
        self.model["nodes"].append({"name":"Body","mesh":0});self.write()
        with self.assertRaisesRegex(ValueError,"visible mesh"):atlas.validate_manifest(self.path)
    def test_changed_bytes(self):
        (self.root/"hero.glb").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError,"hash mismatch"):atlas.validate_manifest(self.path)
    def test_evidence_changed(self):
        (self.root/"identity.txt").write_text("changed")
        with self.assertRaisesRegex(ValueError,"evidence hash"):atlas.validate_manifest(self.path)
    def test_traversal(self):
        self.row["file"]="../outside.glb";self.write()
        with self.assertRaisesRegex(ValueError,"out-of-root"):atlas.validate_manifest(self.path)

if __name__=="__main__":unittest.main()

#!/usr/bin/env python3
"""Read-only frozen Genesis web candidate intake. Never deploys."""
import hashlib, json, os, pathlib, re, stat, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request, zipfile
SOURCE="8281c9660598850b99f6d977c493c827dd48bf66"
REPO="faust-0612/BUKLOD-Rork"
RUN=52742382836
ARTIFACT=18237027313
DIGEST="a9db5d9979acf9787a422798e35493139e47f5b9c5705460d55f7116a691a57f"
FILE_COUNT=429 # Candidate run 52742382836 uploaded 431 files: static tree + two receipts.
MAX_ARCHIVE=128*1024*1024
MAX_EXPANDED=512*1024*1024
ALLOWED={".buklod/scopes/genesis-dec30-exact-delivery.json","scripts/read-genesis-protected-android-artifact.cjs","scripts/genesis-lean-release.cjs","scripts/verify-genesis-frozen-web-artifact.py","tests/genesis-release-v2.test.cjs","scripts/genesis-release-web-intake.py","tests/genesis-release-web.test.cjs",".buklod/scopes/genesis-dec30-web-intake-count.json","scripts/promote-protected-genesis-android.cjs",".buklod/scopes/genesis-dec30-web-rollback-baseline.json","scripts/genesis-release-web.cjs",".buklod/scopes/genesis-dec30-web-dual-baseline.json",".buklod/scopes/genesis-dec30-web-immutable-recovery.json"}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=urllib.request.build_opener(NoRedirect())
class IntakeError(ValueError):
    pass
def require(ok, message):
    if not ok: raise IntakeError(message)
def api(path,token):
    request=urllib.request.Request("https://api.github.com/repos/"+REPO+path,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
    return OPENER.open(request,timeout=30)
def trusted_location(raw):
    u=urllib.parse.urlsplit(raw)
    return u.scheme=="https" and not u.username and not u.password and u.port is None and bool(u.hostname and (u.hostname.endswith(".blob.core.windows.net") or u.hostname.endswith(".actions.githubusercontent.com")))
def verify_source():
    subprocess.run(["git","merge-base","--is-ancestor",SOURCE,"HEAD"],check=True,timeout=30)
    diff=subprocess.check_output(["git","diff","--no-renames","--name-only","-z",SOURCE,"HEAD","--"],timeout=30).decode().split("\0")
    require(set(filter(None,diff))<=ALLOWED,"Unapproved source delta")
def download(destination,token):
    with api("/actions/runs/"+str(RUN),token) as response: run=json.load(response)
    with api("/actions/artifacts/"+str(ARTIFACT),token) as response: artifact=json.load(response)
    require(run["id"]==RUN and run["head_sha"]==SOURCE and run["repository"]["full_name"]==REPO and run["head_repository"]["full_name"]==REPO and run["event"]=="workflow_dispatch" and run["actor"]["login"]=="faust-0612" and run["triggering_actor"]["login"]=="faust-0612" and run["head_branch"]=="main" and run["conclusion"]=="success" and run["path"].split("@")[0]==".github/workflows/genesis-web-current-export.yml","Unverified export run")
    require(artifact["id"]==ARTIFACT and artifact["workflow_run"]["id"]==RUN and artifact["workflow_run"]["head_sha"]==SOURCE and artifact["name"]=="genesis-web-classroom-candidate-"+SOURCE and artifact["digest"]=="sha256:"+DIGEST and artifact["expired"] is False,"Artifact metadata mismatch")
    try:
        with api("/actions/artifacts/"+str(ARTIFACT)+"/zip",token): raise ValueError("Expected signed archive redirect")
    except urllib.error.HTTPError as error:
        location=error.headers.get("Location","")
        require(error.code in (301,302,303,307,308) and trusted_location(location),"Unsafe archive redirect")
        error.close()
    # Never forward GitHub credentials to the signed archive origin.
    h=hashlib.sha256(); size=0
    with OPENER.open(location,timeout=60) as response, open(destination,"xb") as out:
        while chunk:=response.read(1024*1024):
            size+=len(chunk); require(size<=MAX_ARCHIVE,"Archive budget exceeded")
            h.update(chunk); out.write(chunk)
    require(h.hexdigest()==DIGEST,"Frozen archive SHA mismatch")
def verify_archive(archive,expected_source=SOURCE):
    with zipfile.ZipFile(archive) as z:
        members={}
        total=0
        for info in z.infolist():
            name=info.filename
            parts=pathlib.PurePosixPath(name).parts
            require(name and not name.startswith("/") and "\\" not in name and not any(x in (".","..") for x in name.rstrip("/").split("/")) and "\n" not in name and "\r" not in name and not any(ord(c)<32 for c in name),"Unsafe archive path")
            require(not stat.S_ISLNK(info.external_attr>>16) and not info.flag_bits&1,"Unsafe ZIP member")
            require(name not in members,"Duplicate ZIP member")
            if info.is_dir():
                require(name.startswith("dist/"),"Unexpected directory")
                continue
            require(name.startswith("dist/") or name in ("web-rc-receipt.json","web-rc-sha256.txt"),"Unexpected archive entry")
            require(info.file_size<=128*1024*1024,"Member budget exceeded")
            total+=info.file_size
            require(total<=MAX_EXPANDED and len(members)<4000,"Expanded archive budget exceeded")
            members[name]=info
        require("dist/index.html" in members and "web-rc-receipt.json" in members and "web-rc-sha256.txt" in members,"Required candidate files absent")
        require(members["web-rc-receipt.json"].file_size<=16384 and members["web-rc-sha256.txt"].file_size<=1024*1024,"Receipt budget exceeded")
        receipt=json.loads(z.read("web-rc-receipt.json"))
        expected={"sourceSha":expected_source,"academy":True,"saliksik":True,"classroomWebBundle":True,"unauthenticatedBrowserSmoke":True,"authenticatedMediaVerified":False,"providerPermissionsVerified":False,"fullParityVerified":False,"hostingChanged":False}
        require(receipt==expected,"Unexpected or overstated candidate receipt")
        hashes={}
        for line in z.read("web-rc-sha256.txt").decode("utf-8").splitlines():
            m=re.fullmatch(r"([0-9a-f]{64})  (dist/[^\r\n]+)",line)
            require(m is not None and m[2] not in hashes,"Invalid hash inventory")
            hashes[m[2]]=m[1]
        require(set(hashes)=={n for n in members if n.startswith("dist/")},"Missing or unlisted dist file")
        backend=False; classroom=False
        for name,digest in hashes.items():
            h=hashlib.sha256()
            with z.open(members[name]) as stream:
                previous=b""
                while chunk:=stream.read(1024*1024):
                    h.update(chunk)
                    if name.startswith("dist/_expo/static/js/web/") and name.endswith(".js"):
                        window=previous+chunk
                        backend=backend or b"yhanxndaqbmuzbdqlblu.supabase.co" in window
                        classroom=classroom or b"BUKLOD_CLASSROOM_WEB_ROLLING" in window
                        previous=window[-128:]
            require(h.hexdigest()==digest,"Export file hash mismatch")
        require(backend and classroom,"Required embedded runtime markers absent")
        return len(hashes)
def self_test():
    import unittest
    class IntakeTests(unittest.TestCase):
        def fixture(self,filename,mode):
            data={"dist/index.html":b"<html></html>","dist/_expo/static/js/web/bundle.js":b"yhanxndaqbmuzbdqlblu.supabase.co BUKLOD_CLASSROOM_WEB_ROLLING"}
            rec={"sourceSha":SOURCE,"academy":True,"saliksik":True,"classroomWebBundle":True,"unauthenticatedBrowserSmoke":True,"authenticatedMediaVerified":False,"providerPermissionsVerified":False,"fullParityVerified":False,"hostingChanged":False}
            inventory="".join(hashlib.sha256(v).hexdigest()+"  "+k+"\n" for k,v in data.items())
            if mode=="tamper":data["dist/index.html"]=b"changed"
            if mode=="extra":data["dist/unlisted.js"]=b"extra"
            if mode=="traversal":data["dist/../escape"]=b"bad"
            if mode=="false-proof":rec["authenticatedMediaVerified"]=True
            with zipfile.ZipFile(filename,"w") as z:
                for k,v in data.items():z.writestr(k,v)
                z.writestr("web-rc-receipt.json",json.dumps(rec))
                z.writestr("web-rc-sha256.txt",inventory)
        def test_good(self):
            with tempfile.TemporaryDirectory() as d:
                p=pathlib.Path(d)/"fixture.zip";self.fixture(p,"good")
                self.assertEqual(verify_archive(p),2)
        def test_bad(self):
            for mode in ("tamper","extra","traversal","false-proof"):
                with self.subTest(mode=mode),tempfile.TemporaryDirectory() as d:
                    p=pathlib.Path(d)/"fixture.zip";self.fixture(p,mode)
                    with self.assertRaises(ValueError):verify_archive(p)
        def test_host(self):
            self.assertTrue(trusted_location("https://test.blob.core.windows.net/file"))
            for u in ("http://test.blob.core.windows.net/file","https://test.blob.core.windows.net.evil.example/file","https://user@test.blob.core.windows.net/file"):
                self.assertFalse(trusted_location(u))
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(IntakeTests))
    require(result.wasSuccessful(),"Frozen intake self-test failed")
if __name__=="__main__":
    try:
        if sys.argv[1:]==["--self-test"]:self_test()
        elif sys.argv[1:]==["--read-only-intake"]:
            verify_source()
            token=os.environ.get("GITHUB_TOKEN","");require(bool(token),"GitHub Actions read token missing")
            with tempfile.TemporaryDirectory() as directory:
                archive=pathlib.Path(directory)/"candidate.zip";download(archive,token)
                files=verify_archive(archive)
                print(json.dumps({"artifactId":ARTIFACT,"sourceSha":SOURCE,"archiveSha256":DIGEST,"verifiedDistFiles":files,"readOnly":True,"productionAuthorized":False}))
        else:raise ValueError("Expected --self-test or --read-only-intake")
    except Exception as error:
        # Do not print URLs, tokens or signed archive locations.
        print("FROZEN WEB INTAKE STOP:",type(error).__name__,str(error).splitlines()[0] if isinstance(error,ValueError) else "operation failed",file=sys.stderr)
        sys.exit(1)

"""Read-only Genesis server rollback readback (no network or writes)."""
from datetime import datetime
from email import policy
from email.parser import BytesParser
import json

GENESIS = "2.0.6-genesis-production-rc"
LEGACY = "1.3.2"
LEGACY_ID = "01a208f7-4b2b-7b77-b1d4-5a7858edabee"
LEGACY_HASH = "dSE4-h-NpNWWrleZwkdFD6x9ul18TqM4RHTZPceCPsw"
PROJECT_URL = "https://u.expo.dev/23dad7d0-389a-406e-8dec-08965dab85d8"

def utc(s):
    t = datetime.fromisoformat(s.replace("Z","+00:00"))
    if t.utcoffset() is None:
        raise ValueError("timezone required")
    return t

def require(test, what):
    if not test:
        raise ValueError(what)

def reject_dupes(items):
    out = {}
    for k,v in items:
        require(k not in out, "duplicate JSON field")
        out[k] = v
    return out

def parse(content_type, body):
    require(len(body) <= 2_000_000, "response exceeds bound")
    require(len(content_type) < 200 and "\r" not in content_type and "\n" not in content_type, "invalid content type")
    if content_type.lower().split(";")[0].strip() in ("application/json","application/expo+json"):
        return {"manifest": json.loads(body,object_pairs_hook=reject_dupes)}
    env = BytesParser(policy=policy.default).parsebytes(b"Content-Type: " + content_type.encode("ascii") + b"\r\nMIME-Version: 1.0\r\n\r\n" + body)
    require(env.is_multipart() and env.get_content_type()=="multipart/mixed" and not env.defects,"invalid multipart envelope")
    got={}
    for p in env.iter_parts():
        require(not p.defects and not p.is_multipart() and p.get_content_disposition()=="form-data","invalid MIME part")
        n=p.get_param("name",header="content-disposition")
        require(n in ("manifest","directive","extensions") and n not in got,"unexpected/duplicate MIME name")
        require(p.get_content_type() in ("application/expo+json","application/json"),"unexpected part type")
        require(not p.get("expo-signature"),"signature must be separately verified against signed native config")
        got[n]=json.loads(p.get_payload(decode=True),object_pairs_hook=reject_dupes)
    return got

def check_response_shape(rec, runtime):
    # Request evidence must come from the trusted transport/capture, not manually asserted.
    require(rec["url"]==PROJECT_URL and rec["status"]==200,"unexpected endpoint or HTTP status")
    h=rec["request"]
    require(h.get("expo-channel-name")=="production" and h.get("expo-platform")=="android" and h.get("expo-runtime-version")==runtime and h.get("expo-protocol-version")=="1","wrong Expo project/channel/platform/runtime/protocol")
    require(not h.get("expo-expect-signature"),"signed deployments require separately verified signed readback")
    return parse(rec["content_type"],rec["body"])

def verify(genesis, legacy, *, current, embedded, rollback_started, observed):
    import uuid
    require(str(uuid.UUID(current))==current and str(uuid.UUID(embedded))==embedded and len({current,embedded,LEGACY_ID})==3,"invalid/colliding update identifiers")
    g=check_response_shape(genesis,GENESIS)
    require(genesis["request"].get("expo-current-update-id")==current and genesis["request"].get("expo-embedded-update-id")==embedded,"mismatched running or embedded update id")
    l=check_response_shape(legacy,LEGACY)
    require(set(g)-{"extensions"}=={"directive"} and set(l)-{"extensions"}=={"manifest"},"expected Genesis directive and legacy manifest only")
    d=g["directive"]
    require(d.get("type")=="rollBackToEmbedded","not rollback-to-embedded")
    require(utc(rollback_started)<=utc(d["parameters"]["commitTime"])<=utc(observed),"stale or future directive")
    lm=l["manifest"]
    require(lm.get("id")==LEGACY_ID and lm.get("runtimeVersion")==LEGACY and lm.get("launchAsset",{}).get("hash")==LEGACY_HASH and len(lm.get("assets",[]))==278 and legacy.get("branch_filter")=='branchname="production"',"legacy baseline not preserved")
    return {"server_directive_observed":True,"legacy_manifest_preserved":True,"client_baseline_restored":False,"production_authorized":False}

if __name__ == '__main__':
    from copy import deepcopy
    a='123e4567-e89b-42d3-a456-426614174000'; b='123e4567-e89b-42d3-a456-426614174001'
    when='2026-12-11T00:00:00Z'; seen='2026-12-11T00:03:00Z'
    payload={"type":"rollBackToEmbedded","parameters":{"commitTime":"2026-12-11T00:02:00Z"}}
    def part(name,obj,headers=''):
        return ('--XS\r\nContent-Type: application/json\r\nContent-Disposition: form-data; name="'+name+'"\r\n'+headers+'\r\n'+json.dumps(obj)+'\r\n').encode()
    def r(rt,name,obj):
        return {"url":PROJECT_URL,"status":200,"content_type":'multipart/mixed; boundary="XS"',"body":part(name,obj)+b'--XS--\r\n',"branch_filter":'branchname="production"',"request":{"expo-channel-name":"production","expo-platform":"android","expo-runtime-version":rt,"expo-protocol-version":"1","expo-current-update-id":a,"expo-embedded-update-id":b}}
    m={"id":LEGACY_ID,"runtimeVersion":LEGACY,"launchAsset":{"hash":LEGACY_HASH},"assets":[{}]*278}
    g=r(GENESIS,'directive',payload); l=r(LEGACY,'manifest',m)
    def invoke(x=g,y=l):
        return verify(x,y,current=a,embedded=b,rollback_started=when,observed=seen)
    assert invoke()=={"server_directive_observed":True,"legacy_manifest_preserved":True,"client_baseline_restored":False,"production_authorized":False}
    bad=[]
    bad.append((g|{"status":204},l))
    bad.append((g|{"url":"https://invalid.test"},l))
    bad.append((g|{"request":g["request"]|{"expo-platform":"ios"}},l))
    bad.append((g|{"request":g["request"]|{"expo-current-update-id":b}},l))
    bad.append((g|{"request":g["request"]|{"expo-expect-signature":"sig"}},l))
    bad.append((r(GENESIS,'directive',{"type":"noUpdateAvailable"}),l))
    bad.append((r(GENESIS,'directive',{"type":"rollBackToEmbedded","parameters":{"commitTime":"2026-12-10T00:00:00Z"}}),l))
    bad.append((r(GENESIS,'directive',{"type":"rollBackToEmbedded","parameters":{"commitTime":"2026-12-13T00:00:00Z"}}),l))
    bad.append((g|{"body":part("directive",payload)+part("directive",payload)+b"--XS--\r\n"},l))
    bad.append((g|{"body":part("directive",payload)+part("manifest",m)+b"--XS--\r\n"},l))
    bad.append((g|{"body":part("directive",payload,"expo-signature: sig\r\n")+b"--XS--\r\n"},l))
    bad.append((g,r(LEGACY,"manifest",m|{"id":a})))
    bad.append((g,r(LEGACY,"manifest",m|{"launchAsset":{"hash":"wrong"}})))
    bad.append((g,l|{"branch_filter":"other"}))
    for i,(x,y) in enumerate(bad):
        try: invoke(x,y)
        except ValueError: pass
        else: raise AssertionError(i)
    print("ROLLBACK_READBACK_DEV_PASS: 1 expected path, 14 fail-closed paths")

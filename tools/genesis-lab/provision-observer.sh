#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
image=node@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
name=genesis-observer32
# One-time bootstrap. No host mounts, published ports or deployment credentials.
docker volume create "$name-key" >/dev/null
docker run --rm -i --network none --read-only --cap-drop ALL --cap-add CHOWN --security-opt no-new-privileges --mount "type=volume,src=$name-key,dst=/vault" "$image" node - <<'JS'
const fs=require('node:fs'), crypto=require('node:crypto');
const key=crypto.generateKeyPairSync('ed25519');
fs.writeFileSync('/vault/observer.pem',key.privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o440});
fs.chownSync('/vault/observer.pem',0,1000);
fs.writeFileSync('/vault/observer.pub',key.publicKey.export({type:'spki',format:'pem'}),{flag:'wx',mode:0o444});
JS
docker volume create "$name-code" >/dev/null
tar --mode=644 --owner=0 --group=0 -cf - scripts/genesis-release-collector.cjs scripts/genesis-release-verifier.cjs scripts/genesis-release-policy.cjs scripts/promote-protected-genesis-android.cjs scripts/read-genesis-protected-android-artifact.cjs scripts/buklod-season2-production-embargo.cjs |docker run --rm --network none --read-only -i --mount "type=volume,src=$name-code,dst=/observer" "$image" tar -xf - -C /observer
docker create --name "$name-host" --mount "type=volume,src=$name-code,dst=/observer,readonly" --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --memory 256m --pids-limit 40 --mount "type=volume,src=$name-key,dst=/etc/buklod/genesis32,readonly" --workdir /observer "$image" node -e 'setInterval(()=>{},60000)' >/dev/null
docker start "$name-host" >/dev/null
docker exec "$name-host" node -e 'const c=require("node:crypto"),fs=require("node:fs"),root="/etc/buklod/genesis32/",p=fs.readFileSync(root+"observer.pub"),m=c.randomBytes(64); if(!c.verify(null,m,p,c.sign(null,m,fs.readFileSync(root+"observer.pem"))))process.exit(1);console.log(c.createHash("sha256").update(p).digest("hex"))'

#!/bin/sh
# Run only from a complete checkout in a disposable Docker lab.
set -eu
cd "$(dirname "$0")/../.."
image=postgres@sha256:69bacad2d537e24ac7f3e54cf875c3f0c2e8a985a40db3f63d27ab777748cd67
docker run -d --network none --name genesis-auth-lab --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=256m --memory=512m --pids-limit=100 --entrypoint sh "$image" -c 'export POSTGRES_PASSWORD=$(head -c32 /dev/urandom|base64); export POSTGRES_INITDB_ARGS="--auth-host=scram-sha-256"; exec docker-entrypoint.sh postgres'
n=0
until docker exec genesis-auth-lab pg_isready -h 127.0.0.1 -U postgres >/dev/null;do
 n=$((n+1));test "$n" -lt 45;sleep 1
done
docker exec genesis-auth-lab createdb -U postgres finance1
node --input-type=module <<'JS'
import {files} from './scripts/db-reconcile/mentoring-finance-fixtures.mjs';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const read=p=>fs.readFileSync(p,'utf8');
const all=files.slice(0,files.indexOf('scripts/db-reconcile/mentoring_share_reversal_candidate.sql')+1);
if(!all.length)throw Error('Missing reversal source');
const sql=all.filter(p=>!p.endsWith('-assertions.sql')||p.endsWith('/mentoring-finance-pglite-assertions.sql')).map(read);
sql.push(read('tests/fixtures/mentoring-progressive-integrity-pglite-assertions.sql').split('do $test$')[0]);
sql.push(read('tests/fixtures/mentoring-share-reversal-pglite-assertions.sql').split('do $test$')[0],'commit;');
execFileSync('docker',['exec','-i','genesis-auth-lab','psql','-XqAt','-U','postgres','-v','ON_ERROR_STOP=1','-d','finance1'],{input:sql.join('\n')});
JS
cd tools/genesis-lab
sh run.sh

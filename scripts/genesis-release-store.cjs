'use strict';
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {hash}=require('./genesis-release-policy.cjs');

// Feed SQL through stdin, never through command-line arguments or an API role.
function transaction(sql) {
  const env={PATH:process.env.PATH,PGHOST:'db.yhanxndaqbmuzbdqlblu.supabase.co',
    PGPORT:'5432',PGDATABASE:'postgres',PGUSER:process.env.GENESIS_PGUSER,
    PGPASSWORD:process.env.GENESIS_PGPASSWORD,PGSSLMODE:'verify-full',
    PGSSLROOTCERT:process.env.GENESIS_CA_FILE,PGCONNECT_TIMEOUT:'10'};
  assert(env.PGUSER && env.PGPASSWORD && env.PGSSLROOTCERT,'Protected MAIN connection required');
  try {
    return execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1'],{
      env,input:"BEGIN; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='25s';\n"+
        sql+'\nCOMMIT;',encoding:'utf8',timeout:60000,stdio:'pipe'}).trim();
  } catch { throw Error('Protected transaction failed or uncertain. Reconcile state before retry.'); }
}
const json=x=>"convert_from(decode('"+Buffer.from(JSON.stringify(x)).toString('base64')+"','base64'),'UTF8')";
async function claim(b,raw,external) {
  const {effects}=await import('./db-reconcile/compose-genesis-release-v2.mjs');
  const digest=hash(raw);
  const release={releaseSha:b.releaseSha,artifactSourceSha:b.sourceSha,bundleSha256:b.bundleSha256,
    runtime:b.runtime,legacyManifestId:b.legacyManifestId,legacyCutoffDisabled:true,proofs:b.evidence};
  const observed=b.action==='restore'?{clientBaselineRestored:true}:
    {runtime:b.runtime,bundleSha256:b.bundleSha256,legacyManifestId:b.legacyManifestId,genesisManifestId:b.updateId};
  const finish="select private.genesis32_finish('"+digest+"');";
  const [sql,standby]=[effects(b.action,true),effects(b.action,false)];
  const apply=sql===standby?sql:
    ["select exists(select from private.genesis32_steps where action='activate' and completed_at is not null) as activated",
      '\\gset','\\if :activated',sql,'\\else',standby,'\\endif'].join('\n');
  transaction([
    "select private.genesis32_claim("+json(b)+"::jsonb,'"+digest+"');",
    "select set_config('buklod.release',"+json(release)+",true) is not null;",
    "select set_config('buklod.observed',"+json(observed)+",true) is not null;",
    apply,external?'':finish
  ].join('\n'));
  console.log('Genesis transition digest',digest);
  return ()=>transaction(finish);
}
async function verifyPendingWeb(b,raw) {
  assert.equal(b.action,'web');
  const {effects}=await import('./db-reconcile/compose-genesis-release-v2.mjs');
  const release={releaseSha:b.releaseSha,artifactSourceSha:b.sourceSha,bundleSha256:b.bundleSha256,
    runtime:b.runtime,legacyManifestId:b.legacyManifestId,legacyCutoffDisabled:true,proofs:b.evidence};
  transaction([
    "select set_config('buklod.release',"+json(release)+",true) is not null;",
    "do $$ begin if not exists(select from private.genesis32_steps where action='web' "+
    "and digest='"+hash(raw)+"' and completed_at is null) or exists("+
    "select from private.genesis32_steps where action='contain') then raise exception 'Web claim lost'; end if; end $$;",
    effects('web',true)
  ].join('\n'));
}
module.exports={claim,verifyPendingWeb};

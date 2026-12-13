'use strict';
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {hash}=require('./genesis-release-policy.cjs');

// Fixed project-bound IPv4 session pooler; never accept a caller-supplied host.
function connectionEnv(source) {
  const project='yhanxndaqbmuzbdqlblu';
  const user=source.GENESIS_PGUSER;
  assert(typeof user==='string' && /^[a-z_][a-z0-9_]{0,62}$/.test(user),
    'Protected MAIN database role required (unqualified role name)');
  assert(source.GENESIS_PGPASSWORD && source.GENESIS_CA_FILE,'Protected MAIN connection required');
  return {PATH:source.PATH,PGHOST:'aws-0-ap-northeast-1.pooler.supabase.com',
    PGPORT:'5432',PGDATABASE:'postgres',PGUSER:user+'.'+project,
    PGPASSWORD:source.GENESIS_PGPASSWORD,PGSSLMODE:'verify-full',
    PGSSLROOTCERT:source.GENESIS_CA_FILE,PGCONNECT_TIMEOUT:'10'};
}
// Feed SQL through stdin, never through command-line arguments or an API role.
function transaction(sql) {
  const env=connectionEnv(process.env);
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
function preflight() {
  const env=connectionEnv(process.env);
  let result;
  try {
    result=execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1'],{
      env,input:"BEGIN READ ONLY; SET LOCAL statement_timeout='10s';\n"+
      "SELECT CASE WHEN current_database()='postgres' AND count(*) >= 0 THEN 'ready' ELSE 'wrong-database' END FROM private.genesis32_steps;\nROLLBACK;",
      encoding:'utf8',timeout:30000,stdio:'pipe'}).trim();
  } catch { throw Error('Protected read-only database preflight failed'); }
  assert(result==='ready','Unexpected preflight response');
  console.log('GENESIS_PROTECTED_DB_PREFLIGHT_PASS: TLS, authentication and journal read access');
}
module.exports={claim,verifyPendingWeb,connectionEnv,preflight};

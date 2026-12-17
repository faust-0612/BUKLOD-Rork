'use strict';
// Runs on the independent observer host. Only the signed request arrives via stdin.
// No publisher credentials, arbitrary URLs, SQL, user-selected paths or signing API.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const policy=require('./genesis-release-policy.cjs');
const {identity}=require('./read-genesis-protected-android-artifact.cjs');
const {backendChecks}=require('./promote-protected-genesis-android.cjs');
const {evidence,validateObservation}=require('./genesis-release-verifier.cjs');
const root='/etc/buklod/genesis32/';
const hex=/^[a-f0-9]{64}$/;
const positive=n=>Number.isSafeInteger(n)&&n>0;
function trusted(file){
  for(const dir of ['/etc/buklod',root.slice(0,-1)]){
    const entry=fs.lstatSync(dir);
    assert(entry.isDirectory()&&entry.uid===0&&!(entry.mode&0o022));
  }
  assert.match(file,/^[A-Za-z0-9_-]+[.][A-Za-z]+$/);
  const fd=fs.openSync(root+file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);
    assert(s.isFile() && s.uid===0 && !(s.mode&0o022) && s.size>0 && s.size<=67108864);
    if(file==='observer.pem')assert(!(s.mode&0o007));
    return fs.readFileSync(fd,'utf8');
  }finally{fs.closeSync(fd);}
}
function finance(a,r){
  assert.equal(a.kind,'MentoringFinance');
  assert.equal(r.kind,'MentoringExtendedReversal');
  for(const item of [a,r]){
    assert.equal(item.role,'authenticated');
    assert.equal(item.isolated,true);
    assert.equal(item.project,'yhanxndaqbmuzbdqlblu');
    assert.equal(item.result,'committed');
    assert.match(item.actorAudit,hex);
    assert.match(item.transaction,hex);
    assert.match(item.historyBefore,hex);
    assert.equal(item.historyBefore,item.historyAfter);
    assert.equal(item.duplicateMutations,0);
    assert.equal(item.unauthorizedWrites,0);
  }
  assert.equal(a.historyAfter,r.historyBefore);
  assert.notEqual(a.actorAudit,r.actorAudit);
  assert.notEqual(a.transaction,r.transaction);
  assert.equal(r.original,a.transaction);
  assert.equal(r.source,a.source);
  assert.match(a.source,hex);
  assert(positive(a.at)&&positive(r.at)&&a.at<r.at&&r.at<=Date.now());
  assert(positive(a.bp)||positive(a.qmp));
  for(const unit of ['bp','qmp']){
    assert(Number.isSafeInteger(a[unit])&&a[unit]>=0);
    assert(Number.isSafeInteger(r[unit])&&r[unit]+a[unit]===0);
    assert([a.before[unit],a.after[unit]].every(n=>Number.isSafeInteger(n)&&n>=0));
    assert.equal(a.before[unit]+a[unit],a.after[unit]);
    assert.equal(r.before[unit],a.after[unit]);
    assert.equal(r.after[unit],a.before[unit]);
  }
}
function native(feed,b,now){
  assert.equal(feed.runtime,policy.runtime);
  assert.equal(feed.build,32);
  assert.equal(feed.channel,'production');
  assert.equal(feed.platform,'android');
  assert.equal(feed.package,'org.mzbministry.buklod');
  assert.equal(feed.signatureVerified,true);
  assert.equal(feed.capture,'native-pre-js');
  assert.equal(feed.lostEvents,0);
  assert(positive(feed.start)&&positive(feed.end)&&feed.start<feed.end&&feed.end<=now&&now-feed.end<=300000);
  const h=b.health;
  const live=['ten','full','activate','cutoff','web'].includes(b.action);
  if(live){
    assert.equal(feed.start,h.start);
    assert.equal(feed.end,h.end);
    assert.equal(feed.updateId,b.updateId);
    assert.equal(feed.percent,h.percent);
  }else assert.equal(feed.percent,0);
  const ids=new Set(),events=new Set(),assigned=new Set(),success=new Map(),seen=new Set();
  let starts=0,crashes=0,controlStarts=0,controlCrashes=0;
  for(const row of feed.assignments){
    assert.match(row.installation,hex);
    assert(!ids.has(row.installation));
    ids.add(row.installation);
    assert(['candidate','baseline'].includes(row.arm));
    if(row.arm==='candidate')assigned.add(row.installation);
  }
  assert(ids.size>0&&ids.size===feed.eligible);
  assert.equal(assigned.size,feed.assigned);
  if(!live)assert.equal(assigned.size,0);
  if(feed.percent===100)assert.equal(assigned.size,ids.size);
  for(const e of feed.attempts){
    assert.match(e.attempt,hex);
    assert(!events.has(e.attempt)&&ids.has(e.installation));
    events.add(e.attempt);
    assert(positive(e.at)&&e.at>=feed.start&&e.at<feed.end);
    assert(['ready','crash','early-crash'].includes(e.outcome));
    const failed=e.outcome!=='ready';
    if(e.bundle===policy.bundle){
      assert(live&&assigned.has(e.installation)&&e.updateId===b.updateId);
      starts++;
      seen.add(e.installation);
      if(failed)crashes++;
      else {
        if(!success.has(e.installation))success.set(e.installation,new Set());
        success.get(e.installation).add(e.at);
      }
    }else{
      assert.equal(e.bundle,b.embeddedSha256);
      assert.equal(e.matched,true);
      controlStarts++;
      if(failed)controlCrashes++;
    }
  }
  assert(events.size===feed.totalAttempts&&controlStarts>0);
  if(!live){assert(controlCrashes<controlStarts);return;}
  const counts={population:ids.size,assigned:assigned.size,installs:seen.size,starts,crashes,controlStarts,controlCrashes};
  for(const [k,n] of Object.entries(counts))assert.equal(h[k],n,k);
  if(seen.size<100)for(const id of seen)assert(success.get(id)?.size>=2,'Missing individual relaunch');
  policy.health(h,b.action,now,b.directFull===true);
}
function provider(feed,b,now,raw=JSON.stringify(b)){
  // Trusted existing collector inputs only; provider reports must be obtained
  // through authenticated read-only exports, not fabricated approval fields.
  policy.providerMonitoring(b,now);
  assert.equal(feed.source,'authenticated-provider-export');
  assert.equal(feed.releaseSha,b.releaseSha);
  assert.equal(feed.transitionDigest,policy.hash(raw));
  assert.deepEqual(feed.baseline,b.monitoring.baseline);
  assert.match(feed.baselineReportDigest,hex);
  assert.equal(feed.providerAccessVerified,true);
  if(['ten','full','activate','cutoff','web'].includes(b.action)){
    policy.providerHealth(b,b.action,now);
    assert.deepEqual(feed.playVitals,b.health.playVitals);
    assert.match(feed.playReportDigest,hex);
    policy.expoWindow(b,feed.expoReport);
  }
}
// Common evidence validation, deliberately independent of the signing transport.
// `read` must come from an independently trusted evidence source; this function
// alone never authenticates provenance or authorizes a production transition.
function collectObservation({raw,ota},read,now=Date.now()){
  assert.equal(typeof read,'function');
  assert(typeof raw==='string'&&raw.length<=16384&&identity(ota)&&ota.preservedArchive);
  // This process attests independently checked evidence, never owner consent.
  // Consent is bound separately by the protected GitHub dispatch digest.
  const b=JSON.parse(raw);
  policy.verify(b,ota,backendChecks,b.action,now);
  assert(!['contain','recover'].includes(b.action));
  const observation={transitionDigest:policy.hash(raw)};
  for(const k of ['releaseSha','runtime','build','bundleSha256','receiptId','evidence'])observation[k]=b[k];
  const load=name=>JSON.parse(read(name+'.json'));
  const db=load('main');
  assert.equal(db.project,'yhanxndaqbmuzbdqlblu');
  assert(positive(db.at)&&db.at<=now&&now-db.at<=300000);
  assert.equal(db.financeHolds,0);
  assert.equal(db.pendingReviews,0);
  assert.equal(db.pendingTransitions,0);
  if(b.action==='restore'){
    const r=load('recovery');
    assert.equal(r.transitionDigest,observation.transitionDigest);
    assert.deepEqual(r.trace,b.trace);
    assert(r.ledgerReconciled===true&&r.cohortsRecovered===true);
    Object.assign(observation,{trace:r.trace,ledgerReconciled:true,cohortsRecovered:true});
  }else{
    assert.equal(db.financeEnabled,['cutoff','web'].includes(b.action));
    for(const [name,digest] of Object.entries(b.evidence)){
      const content=read(name+'.receipt');
      assert(content.length>0);
      assert.equal('sha256:'+policy.hash(content),digest);
    }
    if(policy.deferredFinance(b)){
      assert.equal(db.financeEnabled,false);
      // No finance mutation or actual lifecycle assertion on standby delivery.
      // Publisher independently rechecks all disabled flags, grants and jobs.
      Object.assign(observation,{financeVerificationDeferred:true,financeStandbyVerified:true,
        authenticatedFinance:false,extendedReversal:false,ledgerReconciled:false});
    }else{
      const pair=['MentoringFinance','MentoringExtendedReversal'].map(name=>{
        const bytes=read(name+(b.actualFinanceProofs?'-actual':'')+'.receipt');
        assert.equal('sha256:'+policy.hash(bytes),(b.actualFinanceProofs||b.evidence)[name]);
        return JSON.parse(bytes);
      });
      finance(...pair);
      Object.assign(observation,{authenticatedFinance:true,extendedReversal:true,ledgerReconciled:true});
      if(b.actualFinanceProofs)observation.actualFinanceProofs=b.actualFinanceProofs;
    }
    const review=load('security');
    assert.deepEqual(review.evidence,b.evidence);
    assert.equal(review.releaseSha,b.releaseSha);
    assert.equal(review.result,'pass');
    assert.equal(review.transitionDigest,observation.transitionDigest);
    Object.assign(observation,{historyUnchanged:true,securityVerified:true});
    if(policy.deferredActual(b)){
      Object.assign(observation,{actualVerificationDeferred:true,providerReportsVerified:false,
        eligibleInstallations:false,nativeLaunchAttempts:false,earlyCrashCoverage:false,assignmentCoverage:false});
    }else if(b.monitoring?.mode===policy.providerMode){
      provider(load('provider'),b,now,raw);
      Object.assign(observation,{monitoring:b.monitoring,providerReportsVerified:true,
        eligibleInstallations:false,nativeLaunchAttempts:false,earlyCrashCoverage:false,assignmentCoverage:false});
    }else{
      native(load('native'),b,now);
      Object.assign(observation,{eligibleInstallations:true,nativeLaunchAttempts:true,
        earlyCrashCoverage:true,assignmentCoverage:true});
    }
    if(b.health)Object.assign(observation,{health:b.health,group:b.group,updateId:b.updateId});
  }
  validateObservation(b,raw,observation);
  return observation;
}
function collect(input,read=trusted,now=Date.now()){
  const {raw,ota}=input;
  const observation=collectObservation(input,read,now);
  const b=JSON.parse(raw);
  const key=crypto.createPrivateKey(read('observer.pem'));
  const pub=crypto.createPublicKey(key);
  assert.equal(key.asymmetricKeyType,'ed25519');
  const packet={raw,ota,observation:JSON.stringify(observation)};
  packet.signature=crypto.sign(null,Buffer.from('genesis-observation-v1\n'+packet.observation),key).toString('base64');
  evidence(b,packet,pub.export({type:'spki',format:'pem'}));
  return packet;
}
module.exports={native,finance,collect,collectObservation,provider};
if(require.main===module){
  try{
    assert(!process.env.GITHUB_ACTIONS&&!process.env.EXPO_TOKEN&&!process.env.GENESIS_PGPASSWORD);
    const packet=collect(JSON.parse(fs.readFileSync(0,'utf8')));
    fs.writeFileSync(1,JSON.stringify(packet));
  }catch{console.error('Observer withheld signature. Check protected evidence sources.');process.exitCode=1;}
}

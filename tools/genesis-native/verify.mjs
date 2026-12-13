const pkg='org.mzbministry.buklod';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const hex=/^[a-f0-9]{64}$/;
function check(ok){if(!ok)throw Error('Rejected observation');}
const url64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const digest=async text=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
const hash=async text=>Array.from(await digest(text),x=>x.toString(16).padStart(2,'0')).join('');
export async function verify(body,p,cert,now=Date.now()){
  check(typeof body==='string'&&body.length<100000&&/^[A-Za-z0-9_-]{43}$/.test(cert));
  const nonce=url64(await digest(body));
  const r=p.requestDetails,a=p.appIntegrity;
  check(r.requestPackageName===pkg&&r.nonce===nonce&&Math.abs(now-Number(r.timestampMillis))<=120000);
  check(a.packageName===pkg&&a.appRecognitionVerdict==='PLAY_RECOGNIZED'&&String(a.versionCode)==='33');
  check(a.certificateSha256Digest.includes(cert)&&p.deviceIntegrity.deviceRecognitionVerdict.includes('MEETS_DEVICE_INTEGRITY'));
  check(p.accountDetails.appLicensingVerdict==='LICENSED');
  const d=JSON.parse(body);
  check(uuid.test(d.salt)&&uuid.test(d.installation)&&Number.isSafeInteger(d.sentAt)&&Math.abs(now-d.sentAt)<120000);
  check(!d.lostEvents&&Array.isArray(d.events)&&d.events.length>0&&d.events.length<=256&&Number.isSafeInteger(d.sequence));
  check(!d.clientHash||hex.test(d.clientHash));
  const installation=await hash('genesis-v1:'+d.installation);
  const events=[];
  for(const e of d.events){
    check(e.sequence===d.sequence-d.events.length+events.length+1&&e.sequence>0);
    check(uuid.test(e.attempt)&&e.build===33&&Number.isSafeInteger(e.at)&&e.at<=d.sentAt&&e.at>=d.sentAt-7*86400000);
    check(typeof e.value==='string');
    if(['start','content','exception','directive','noManifest'].includes(e.kind))check(e.value==='');
    else if(e.kind==='route')check(/^[a-zA-Z0-9_./-]{1,120}$/.test(e.value));
    else check(['offer','embedded','selected','previousCrash','previousExit'].includes(e.kind)&&uuid.test(e.value));
    events.push({sequence:e.sequence,attempt:await hash(e.attempt),at:e.at,kind:e.kind,
      value:e.kind.startsWith('previous')?await hash(e.value):e.value});
  }
  return {nonce,installation,clientHash:d.clientHash||null,events};
}
export function cohort(events,branches,updates){
  const arms=new Set();
  for(const e of events){
    if(e.kind==='route')arms.add(branches.get(e.value));
    if(e.kind==='offer')arms.add(updates.get(e.value));
  }
  const [arm]=arms;
  check(arms.size===1&&['baseline','candidate'].includes(arm));
  return arm;
}
export function attempts(events){
  const rows=new Map();
  let seq=0;
  for(const e of events){
    check(e.sequence===++seq);
    if(e.kind==='start'){
      check(!rows.has(e.attempt));
      rows.set(e.attempt,{attempt:e.attempt,at:e.at,outcome:'unknown'});
    }
    const row=rows.get(e.attempt);
    check(row);
    if(['embedded','selected'].includes(e.kind)){
      check(!row.updateId);
      row.updateId=e.value;
      row.embedded=e.kind==='embedded';
    }
    if(e.kind==='content'&&row.outcome==='unknown')row.outcome='ready';
    if(['previousCrash','exception'].includes(e.kind)){
      const target=e.kind==='previousCrash'?rows.get(e.value):row;
      check(target);
      target.outcome=target.outcome==='ready'||target.outcome==='crash'?'crash':'early-crash';
    }
  }
  return [...rows.values()];
}

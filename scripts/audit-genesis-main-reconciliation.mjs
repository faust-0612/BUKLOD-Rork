import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const sha=/^[a-f0-9]{40}$/;
const [base,candidate,out]=process.argv.slice(2);
if(!sha.test(base)||!sha.test(candidate)||!out)throw Error('Two immutable commits and an output file are required');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:45000,maxBuffer:32*1024*1024});
if(git('rev-parse','refs/remotes/origin/main').trim()!==base)throw Error('Protected main moved; obtain fresh baseline');
git('merge-base','--is-ancestor',base,candidate);
const tree=git('rev-parse',candidate+'^{tree}').trim();
const read=(commit,file)=>git('show',commit+':'+file);
const flat=git('diff','--no-renames','--name-status','-z',base,candidate,'--').split('\0');
if(flat.pop()!==''||flat.length%2)throw Error('Malformed exact tree comparison');
const set=new Set(),changes=[];
for(let i=0;i<flat.length;i+=2){
 const [status,file]=flat.slice(i,i+2);
 if(!/^[AMDT]$/.test(status)||!file||file.startsWith('/')||file.includes('\\')||file.split('/').includes('..')||set.has(file))throw Error('Unrecognized path or change in exact tree comparison');
 set.add(file);
 changes.push({status,file});
}
changes.sort((a,b)=>a.file < b.file?-1:a.file > b.file?1:0);
const hash=value=>createHash('sha256').update(value).digest('hex');
const isScope=file=>/^\.buklod\/scopes\/[^/]+\.json$/.test(file);
const isTest=file=>/^(?:tests\/|__tests__\/).+\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(file)||/^supabase\/tests\/.+\.sql$/.test(file);
const components=changes.filter(({file})=>isScope(file)).map(({file,status})=>{
 if(status==='D')return {file,status,contractVersion:null};
 try{
  const raw=read(candidate,file), parsed=JSON.parse(raw);
  return {file,status,contractVersion:parsed.contractVersion??null,digest:hash(raw)};
 }catch{return {file,status,contractVersion:null,unreadable:true};}
});
const touchedControl=changes.filter(({file})=>/^\.github\/workflows\/.*(?:production|deploy|release)|^scripts\/.*(?:embargo|engineering|protected-feature-lock)|^(?:ios|android)\/|^eas\.json$|^app\.config\./i.test(file));
const removedTests=changes.filter(({file,status})=>status==='D'&&isTest(file));
const appProducts=changes.filter(({file})=>/^(?:src|assets|supabase|android|ios)\//.test(file));
const report={
 version:1,purpose:'inspection-only; no deployment or approval',
 main:base,candidate,tree,diffSha256:hash(JSON.stringify(changes)),
 fileCount:changes.length,productPathCount:appProducts.length,
 testCounts:{modifiedOrAdded:changes.filter(({file,status})=>status!=='D'&&isTest(file)).length,removed:removedTests.length},
 componentCounts:{total:components.length,nonV2:components.filter(c=>c.contractVersion!==2).length},
 components,removedTests,touchedControl,changes,
};
writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({purpose:report.purpose,main:base,candidate,tree,
 diffSha256:report.diffSha256,fileCount:report.fileCount,totalComponents:report.componentCounts.total,
 nonV2:report.componentCounts.nonV2,removedTests:report.testCounts.removed,releaseControlPaths:touchedControl.length}));

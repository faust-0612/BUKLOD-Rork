import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SALIKSIK_STARTER_QUESTIONS, buildSaliksikLearningPaths,
  abakaContinuationState, abakaPublishedCursor, shouldRefreshAbakaCatalog
} from '../src/lib/faithStudyJourney.mjs';

const fixture = (collectionId, doneCount, canonical = true) => Array.from({ length: 9 }, (_, i) => ({
  id: collectionId + i, collection_id: collectionId,
  collection_title: canonical ? 'What does the passage teach?' : 'Legacy study',
  source_mode: canonical ? 'CANONICAL_BIBLE_CORPUS' : 'ADMIN_MANUSCRIPT',
  tier: i === 8 ? 'master' : i % 2 === 0 ? 'discover' : 'investigate',
  completed: i < doneCount,
}));

test('research questions are reusable exact topic/reference combinations, with no auto request on select', () => {
  assert.equal(new Set(SALIKSIK_STARTER_QUESTIONS.map(x => x.question)).size,3);
  for(const question of SALIKSIK_STARTER_QUESTIONS) {
    assert.ok(question.question.length >= 12 && question.question.length <= 180);
    assert.match(question.reference,/^[A-Za-z]+ \d+:\d+-\d+$/);
    assert.ok(['exegetical','practical'].includes(question.method));
  }
  const lab = readFileSync(new URL('../src/components/BuklodSaliksikResearchLab.tsx',import.meta.url),'utf8');
  assert.match(lab,/onPress=\{\(\)=>\{setQuestion\(item.question\);setReference\(item.reference\);setMethod\(item.method\);\}\}/);
  assert.match(lab,/onPress=\{\(\)=>void submit\(\)\}/);
});

test('the next guided step follows server order rather than title or tier sorting', () => {
  const a=fixture('a',3), b=fixture('b',0,false);
  const alternating=a.flatMap((item,i)=>[item,b[i]]);
  const [first,second]=buildSaliksikLearningPaths(alternating);
  assert.equal(first.canonical,true);
  assert.equal(first.done,3);
  assert.equal(first.next.id,'a3');
  assert.equal(first.next.tier,'investigate');
  assert.deepEqual(first.entries,a);
  assert.equal(second.canonical,false);
  assert.equal(second.next.id,'b0');
  assert.equal(second.masterReady,false);
  assert.equal(second.unlocked,false);
});

test('the Master and manuscript are not recommended or unlocked before the proper server receipts', () => {
  for(let n=0;n<8;n++){
    const path=buildSaliksikLearningPaths(fixture('a',n))[0];
    assert.equal(path.next.id,'a'+n);
    assert.equal(path.masterReady,false);
    assert.equal(path.unlocked,false);
  }
  const master=buildSaliksikLearningPaths(fixture('a',8))[0];
  assert.equal(master.next.id,'a8');
  assert.equal(master.masterReady,true);
  assert.equal(master.unlocked,false);
  const complete=buildSaliksikLearningPaths(fixture('a',9))[0];
  assert.equal(complete.next,undefined);
  assert.equal(complete.unlocked,true);
  const incomplete=fixture('a',9);
  incomplete.splice(3,1);
  assert.equal(buildSaliksikLearningPaths(incomplete)[0].unlocked,false);
  const duplicate=fixture('a',9);
  duplicate[7].id=duplicate[6].id;
  assert.equal(buildSaliksikLearningPaths(duplicate)[0].masterReady,false);
  assert.equal(buildSaliksikLearningPaths(duplicate)[0].unlocked,false);
});

test('ABaKa no-more state distinguishes offline, request errors, loading and unfinished pages', () => {
  const base={completed:true,hasMore:false,loading:false,online:true,checked:true,failed:false};
  assert.equal(abakaContinuationState(base),'caught_up');
  assert.equal(abakaContinuationState({...base,online:false}),'offline');
  assert.equal(abakaContinuationState({...base,failed:true}),'unconfirmed');
  assert.equal(abakaContinuationState({...base,checked:false}),'unconfirmed');
  assert.equal(abakaContinuationState({...base,hasMore:true}),'more');
  assert.equal(abakaContinuationState({...base,completed:false}),'available');
  assert.equal(abakaContinuationState({...base,loading:true}),'loading');
  const now=1_800_000;
  assert.equal(shouldRefreshAbakaCatalog('caught_up',0,now),true);
  assert.equal(shouldRefreshAbakaCatalog('caught_up',1,now),false);
  for(const state of ['offline','more','available','loading','unconfirmed']){
    assert.equal(shouldRefreshAbakaCatalog(state,0,now*2),false);
  }
});

test('ABaKa cursor preserves exact publication timestamp and stable ID ordering, not draft creation time', () => {
  const stamp='2026-12-30T21:00:00.987654+00:00';
  assert.equal(abakaPublishedCursor({publishedAt:stamp,id:'doctrine-10000'}),
    'published_at.gt.'+stamp+',and(published_at.eq.'+stamp+',lesson_id.gt.doctrine-10000)');
  assert.equal(abakaPublishedCursor({publishedAt:stamp+',malicious.eq.true',id:'doctrine-0001'}),null);
  assert.equal(abakaPublishedCursor({publishedAt:stamp,id:'doctrine-0001,malicious.eq.true'}),null);
  assert.equal(abakaPublishedCursor({publishedAt:'invalid',id:'doctrine-0001'}),null);
  assert.equal(abakaPublishedCursor(undefined),null);
  const catalog=readFileSync(new URL('../src/data/faith/abcDoctrinalCatalog.ts',import.meta.url),'utf8');
  assert.match(catalog,/\.eq\('published', true\)/);
  assert.match(catalog,/\.order\('published_at'/);
  assert.match(catalog,/await query\.or\(cursor\)/);
  assert.doesNotMatch(catalog,/correct_option/);
  const directory=readFileSync(new URL('../src/app/faith/abc/index.tsx',import.meta.url),'utf8');
  assert.match(directory,/AccountScopedAbakaDirectory key=/);
  assert.match(directory,/serverProgressLoaded\|\|!Array\.isArray/);
  assert.match(directory,/shouldRefreshAbakaCatalog\(continuation,lastCatalogCheck\.current,Date\.now\(\)\)/);
  assert.doesNotMatch(directory,/functions\.invoke|buklod_abaka_auto_(?:claim|save|fail)_v1/);
  assert.match(directory,/BuklodDirectoryAd placementId="abaka_directory_banner"/);
});

test('published ABAKA query fetches a newly reviewed lesson despite an earlier removal, not past the shifted offset', async () => {
  const {stripTypeScriptTypes}=await import('node:module');
  const source=readFileSync(new URL('../src/data/faith/abcDoctrinalCatalog.ts',import.meta.url),'utf8');
  const code=stripTypeScriptTypes(source)
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm,'')
    .replace(/^export\s+/gm,'');
  const row=(id,time)=>({lesson_id:id,series_key:'series',series_title:'Study',
    position:1,code:id,title:'Original reviewed lesson',difficulty:'intermediate',prerequisite_id:null,
    body_blocks:[{kind:'body',text:'Reviewed material'}],assessment_prompt:'Question?',
    assessment_options:['A','B','C','D'],published_at:time});
  const old=row('doctrine-0001','2026-12-01T21:00:00+00:00');
  const anchor=row('doctrine-0002','2026-12-02T21:00:00+00:00');
  const newest=row('doctrine-0003','2026-12-03T21:00:00+00:00');
  let rows=[old,anchor];
  const calls=[];
  const supabase={from(table){
    assert.equal(table,'buklod_abc_doctrinal_lessons');
    const query={select(fields){assert.match(fields,/published_at/);assert.doesNotMatch(fields,/correct_option/);return query;},
      eq(field,value){assert.deepEqual([field,value],['published',true]);return query;},
      order(field){calls.push(['order',field]);return query;},
      or(filter){assert.equal(filter,abakaPublishedCursor({id:anchor.lesson_id,publishedAt:anchor.published_at}));
        query.after=true;return query;},
      range(start,end){calls.push(['range',start,end]);
        const items=query.after?rows.filter(x=>x.published_at>anchor.published_at):rows;
        return Promise.resolve({data:items.slice(start,end+1),error:null});
      }};
    return query;
  }};
  const load=new Function('supabase','abakaPublishedCursor',code+'\nreturn loadPublishedDoctrinalLessons;')(supabase,abakaPublishedCursor);
  const first=await load(0);
  assert.deepEqual(first.map(x=>x.id),[old.lesson_id,anchor.lesson_id]);
  rows=[anchor,newest];
  const next=await load(first.length,first.at(-1));
  assert.deepEqual(next.map(x=>x.id),[newest.lesson_id]);
  assert.deepEqual(calls.filter(x=>x[0]==='range'),[['range',0,79],['range',0,79]]);
  assert.deepEqual(calls.filter(x=>x[0]==='order').map(x=>x[1]),['published_at','lesson_id','published_at','lesson_id']);
});

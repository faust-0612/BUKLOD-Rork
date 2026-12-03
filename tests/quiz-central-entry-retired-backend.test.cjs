const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=(p)=>fs.readFileSync(p,'utf8');
const entry=read('src/lib/buklodQuizEntry.ts');
test('all Quiz entry routes use the canonical MAIN backend, not the retired project',()=>{
  assert.match(entry,/https:\/\/yhanxndaqbmuzbdqlblu\.supabase\.co\/functions\/v1\/buklod-quiz-entry-v2/);
  assert.doesNotMatch(entry,/cjtehbfspgimyhifnjon|buklod-quiz-main-entry-v1/);
  for(const [path,source] of [
    ['src/components/BuklodFoundationWorkspaceNav.tsx','buklod-main-profile'],
    ['src/components/classroom/BuklodQuizStudentEntry.tsx','buklod-main-classroom-student'],
    ['src/app/profile/buklod-classroom.tsx','buklod-main-classroom'],
    ['src/app/profile/buklod-faculty.tsx','buklod-main-faculty-examiner'],
    ['src/app/profile/buklod-faculty-quiz-results.tsx','buklod-main-faculty-results']
  ]){
    const caller=read(path);
    assert.ok(caller.includes('openBuklodQuizFromMain'));
    assert.ok(caller.includes("source: '"+source+"'"));
    assert.doesNotMatch(caller,/cjtehbfspgimyhifnjon|https:\/\/buklod-quiz\.expo\.app/);
  }
});
test('one-time handoff rejects legacy, arbitrary or token-in-query destinations',()=>{
  assert.match(entry,/supabase\.auth\.getUser\(accessToken\)/);
  assert.match(entry,/supabase\.auth\.refreshSession\(\)/);
  assert.match(entry,/result\.session_launch_ready !== true/);
  assert.match(entry,/destination\.origin !== 'https:\/\/buklod-quiz\.expo\.app'/);
  assert.match(entry,/destination\.pathname !== '\/' \|\| destination\.search/);
  assert.match(entry,/fragment\.getAll\('buklod_quiz_token_hash'\)\.length !== 1/);
  assert.match(entry,/destination\.hash !== '#buklod_quiz_token_hash='/);
  assert.match(entry,/await Linking\.openURL\(launchUrl\)/);
});

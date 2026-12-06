import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const raw=fs.readFileSync('src/lib/myJourney/model.ts','utf8');
const js=ts.transpileModule(raw,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {suggestions,diaryText,diaryHtml}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const entry=(id,kind,occurred_at,title,body)=>({id,kind,occurred_at,title,body,source_key:null});
test('diary chronological with unchanged text and no input mutation',()=>{
 const a=entry('2','goal','2026-12-02T00:00:00Z','Goal','line 1\nline 2'),b=entry('1','journal','2025-01-01T00:00:00Z','Memory','original');
 const rows=[a,b];const out=diaryText(rows);
 assert.ok(out.indexOf('Memory')<out.indexOf('Goal'));assert.ok(out.includes(a.body));assert.equal(rows[0],a);
});
test('prompts ground goal in the entry and do not infer noncompliance',()=>{
 assert.match(suggestions([])[0],/Start/);
 assert.ok(suggestions([entry('1','goal','2026-01-01','Read','')]).some(s=>s.includes('Read')));
 assert.ok(!suggestions([entry('1','journal','2026-01-01','Test','')]).some(s=>s.includes('recorded goal')));
});
test('Profile access and account-keyed route',()=>{
 assert.match(fs.readFileSync('src/app/(tabs)/me.tsx','utf8'),/router\.push\('\/profile\/my-journey'/);
 assert.match(fs.readFileSync('src/app/profile/my-journey.tsx','utf8'),/<Journal key=\{user.id\}/);
});

test('printable diary escapes active markup and keeps historical order',()=>{
 const rows=[entry('2','journal','2026-12-01','Later','<script>alert(1)</script>'),entry('1','journal','2025-01-01','Earlier','A & B')];
 const html=diaryHtml(rows);
 assert.ok(html.indexOf('Earlier')<html.indexOf('Later'));
 assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('A &amp; B'));assert.ok(!html.includes('<script>'));
});

test('history capture is expected-account bound and remains invoker scoped',()=>{
 const sql=fs.readFileSync('supabase/migrations/20261202010000_buklod_my_journey.sql','utf8');
 assert.match(sql,/security invoker set search_path/);
 assert.match(sql,/me is distinct from p_expected_user/);
 assert.match(sql,/on conflict\(user_id,source_key\) do nothing/);
 assert.match(fs.readFileSync('src/app/profile/my-journey.tsx','utf8'),/p_expected_user:userId/);
});

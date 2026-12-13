import test from 'node:test';
import assert from 'node:assert/strict';
import {kingdomTraceCells} from '../src/features/games/kingdom/platform/gestureRules.mjs';
import {createWordRound,wordPathValid} from '../src/features/games/kingdom/platform/wordTrailRules.ts';
import {createPairRound} from '../src/features/games/trudice/picturePairsRules.ts';
import {createCodeRound,CODE_LEVELS} from '../src/features/games/quin/codeBreakerRules.ts';
import {createMelodyRound,createBeatRound} from '../src/features/games/lhen/musicCityRules.ts';
import {createMatch3Round,match3LegalSwaps,match3Matches} from '../src/features/games/kingdom/platform/matchThreeRules.ts';
test('fast trace keeps intermediate cells',()=>{
 const rect={x:0,y:0,width:100,height:100};
 assert.deepEqual(kingdomTraceCells({x:12,y:12},{x:87,y:12},rect,4),[0,1,2,3].map(col=>({row:0,col})));
});
test('seeded layouts are valid and varied',()=>{
 for(let seed=1;seed<=24;seed++)for(let level=0;level<3;level++){
  const p=createPairRound(level,seed);
  for(const x of p.deck)assert.equal(p.deck.filter(c=>c.symbol===x.symbol).length,2);
  const c=createCodeRound(level,seed);assert.equal(new Set(c.secret).size,CODE_LEVELS[level].digits);
  for(const game of ['phan-market-match','jawo-nature-match','vhen-harvest-match']){
   const m=createMatch3Round(game,level,seed);assert.ok(match3LegalSwaps(m.board).length);assert.equal(match3Matches(m.board).length,0);
  }
  for(const game of ['trudice-word-garden','niel-word-explorer']){
   const w=createWordRound(game,level,seed);
   function find(word,path=[]){if(path.length===word.length)return true;for(let row=0;row<4;row++)for(let col=0;col<4;col++)if(w.board[row][col]===word[path.length]&&wordPathValid(w.board,[...path,{row,col}])&&find(word,[...path,{row,col}]))return true;return false;}
   for(const word of w.words)assert.ok(find(word),word);
  }
  assert.equal(createMelodyRound(level,seed).notes.length,[3,5,7][level]);
  assert.equal(createBeatRound(level,seed).target.length,4);
 }
 assert.notDeepEqual(createPairRound(0,1).deck,createPairRound(0,2).deck);
});

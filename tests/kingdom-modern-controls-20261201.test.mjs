import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSudokuPuzzle,countSudokuSolutions} from '../src/features/games/van/sudokuRules.ts';
import {makeScriptureWordPuzzle,scriptureWordAt} from '../src/features/games/christian/scriptureWordRules.ts';
import {readFileSync} from 'node:fs';
test('varied Sudoku puzzles retain unique solutions and progressive clue counts',()=>{
 for(let variant=1;variant<=12;variant++){
  let previous=82;
  for(let level=0;level<3;level++){
   const puzzle=makeSudokuPuzzle(level,variant);
   assert.equal(countSudokuSolutions(puzzle.starting),1);
   assert.ok(puzzle.clues<previous);previous=puzzle.clues;
   assert.deepEqual(puzzle,makeSudokuPuzzle(level,variant));
  }
 }
 assert.notDeepEqual(makeSudokuPuzzle(0,1).starting,makeSudokuPuzzle(0,2).starting);
});
test('word search replay layouts differ and every target remains reachable',()=>{
 for(let variant=1;variant<=24;variant++)for(let level=0;level<3;level++){
  const puzzle=makeScriptureWordPuzzle(level,variant);
  for(const word of puzzle.words){
   const cells=puzzle.placements[word.word];
   assert.equal(scriptureWordAt(puzzle,cells[0],cells.at(-1))?.word,word.word);
  }
 }
 assert.notDeepEqual(makeScriptureWordPuzzle(0,1).grid,makeScriptureWordPuzzle(0,2).grid);
});
test('gesture adapters retain the canonical game actions and auto wave lifecycle',()=>{
 const read=p=>readFileSync(new URL('../src/features/games/'+p,import.meta.url),'utf8');
 assert.match(read('ace/ChessMasterGameV1.tsx'),/tapSquare\(to\)/);
 assert.match(read('christian/ScriptureWordSearchGameV1.tsx'),/pick\(end\)/);
 assert.match(read('ace/TowerTacticsGameV1.tsx'),/click\(cell.row,cell.col,type,true\)/);
 assert.match(read('ace/TowerTacticsGameV1.tsx'),/clearInterval\(timer\)/);
 assert.match(read('kingdom/platform/useKingdomBoardDrop.ts'),/c.revision!==drag.revision/);
});

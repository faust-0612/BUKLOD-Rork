import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const motion = readFileSync('src/components/BuklodPostMotion.tsx','utf8');

test('ambience uses distinct vector silhouettes and layered light, not uniform solid dots',()=>{
  for (const name of ['rain','storm','snow','mist','sparkles','fireflies','petals','sunrays','dust','bokeh','stars','autumn','underwater']) {
    assert.ok(motion.includes("'"+name+"'"), name);
  }
  assert.match(motion,/RadialGradient/);
  assert.match(motion,/LinearGradient/);
  assert.match(motion,/preset==='petals'\?/);
  assert.match(motion,/preset==='autumn'\?/);
  assert.match(motion,/preset==='underwater'\?/);
  assert.match(motion,/preset==='fireflies'&&<Circle/);
  assert.match(motion,/<Sprite preset=\{preset\}/);
});
test('particles have independent phases and bounded offscreen wrap',()=>{
  assert.match(motion,/phase:\(\(\(i\*17\+3\)%37\)\+\.5\)\/37/);
  assert.match(motion,/Math\.sin\(TAU\*\(k\+p\.phase\)\)/);
  assert.match(motion,/Math\.cos\(TAU\*\(k\+p\.phase\)\)/);
  assert.match(motion,/inputRange:\[0,split-\.0001,split,1\]/);
  assert.match(motion,/outputRange:\[at\(p\.phase\),end,edge,at\(p\.phase\)\]/);
  for(let i=0;i<24;i++){
    const phase=(((i*17+3)%37)+.5)/37, split=1-phase;
    assert.ok(split-.0001>0 && split<1);
    const edge=-80,end=340,at=q=>edge+(end-edge)*q;
    assert.ok(at(phase)>=edge&&at(phase)<=end);
  }
});
test('renderer retains privacy, touch, performance and accessibility boundaries',()=>{
  assert.match(motion,/const count=preset==='storm'\?24/);
  assert.match(motion,/isInteraction:false/);
  assert.match(motion,/useNativeDriver:Platform\.OS!=='web'/);
  assert.match(motion,/running=active&&appActive&&!reduceMotion/);
  assert.match(motion,/pointerEvents="none"/);
  assert.match(motion,/AppState\.addEventListener/);
  assert.match(motion,/progress\.stopAnimation\(\)/);
  assert.match(motion,/return \(\)=>animation\.stop\(\)/);
  assert.doesNotMatch(motion,/expo-video|expo-audio|fetch\(/);
});

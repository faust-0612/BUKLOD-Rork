import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const src = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const scene = src('src/features/season2/genesis/GenesisCinematicStartup.tsx');
test('center logo, creation burst and complete Genesis copy as one native-screen-sized unit', () => {
  const marker = '<View pointerEvents="none" style={styles.composition}>\n            <View style={styles.centeredBrandGroup}>';
  assert.ok(scene.includes(marker), 'Only the full logo + title group should be centered');
  const start = scene.indexOf(marker);
  const end = scene.indexOf('          </View>\n        </Animated.View>', start);
  const group = scene.slice(start,end);
  for (const element of [
    '<View style={[styles.markFrame, { width: MARK_SIZE, height: MARK_SIZE }]}>',
    '<FirstLightBurst phase={phase} lightweight={lightweight}/>',
    '<Image source={TRANSPARENT_GREEN_B}',
    '<Text style={styles.season}>BUKLOD · SEASON 2</Text>',
    '<Text style={styles.title}>{GENESIS_IDENTITY.title}</Text>',
    '<Text style={styles.verse}>',
  ]) assert.ok(group.includes(element), 'Missing centered element: ' + element);
  assert.ok(scene.includes("composition:{position:'absolute',top:0,left:0,width:LOCKED_SCREEN.width,height:LOCKED_SCREEN.height,alignItems:'center',justifyContent:'center'}"));
  assert.ok(scene.includes("centeredBrandGroup:{width:'100%',alignItems:'center',justifyContent:'center',paddingHorizontal:12}"));
  assert.ok(scene.includes("stage:{position:'absolute',top:0,left:0,zIndex:99999"));
});
test('keep timed single-shot cinematic, accessibility and chrome/biometric gate unchanged', () => {
  for (const token of [
    'useNativeDriver: true',
    'isReduceMotionEnabled()',
    "AppState.addEventListener('change'",
    'subscribeBuklodStartupChromeReady',
    'markBuklodStartupChromeReady',
    'SplashScreen.hideAsync()',
    'if (!splashGone || !visible || !foreground || holdDone || motionReduced === null) return;',
    'if (!splashGone || !holdDone || !chromeReady || !routeReady || !visible || !foreground) return;',
    'duration: motionReduced ? 180 : CINEMATIC_MS[STARTUP_QUALITY]',
    'duration: motionReduced ? 100 : 180',
  ]) assert.ok(scene.includes(token), 'Broken launch safeguard: ' + token);
});
test('MAIN matches the signed 2.0.6 Play configuration and its production build profile', () => {
  const signedBlob = commit => execFileSync('git',['rev-parse',commit+':app.config.js'],{encoding:'utf8'}).trim();
  const expected = signedBlob('4c311efb1d51906cb128259ad6efbca066ae70e6');
  assert.equal(expected,'ad6c9c012e2ef7e084d14c055c5ab819937b7556');
  assert.equal(signedBlob('f1bca8319113402caffe99bd78c7ed0e963f963f'),'608472fa082f4a2314efc9a3d1417679e0032e15');
  const profileName='season2-genesis-production-aab';
  const signedProfiles=JSON.parse(execFileSync('git',['show','4c311efb1d51906cb128259ad6efbca066ae70e6:eas.json'],{encoding:'utf8'})).build;
  const profile=JSON.parse(src('eas.json')).build[profileName];
  assert.deepEqual(profile,signedProfiles[profileName]);
  assert.equal(profile.environment,'production');
  assert.equal(profile.channel,'production');
  const actual=src('app.config.js');
  const actualBlob=execFileSync('git',['hash-object','app.config.js'],{encoding:'utf8'}).trim();
  assert.equal(actualBlob,expected,'Native config differs from the pinned signed release lane: rebuild or reconcile before OTA');
  assert.ok(actual.includes(": './assets/release/splash-icon.png'"), 'Existing native splash remains pinned');
  assert.ok(actual.includes("genesisNativePreview ? './assets/season2/genesis/genesis-green-b-transparent.png'"), 'Signed 2.0.6 Genesis native green B splash remains pinned');
  const preview = src('src/components/BuklodMainBrandIntro.tsx');
  assert.ok(preview.includes('if (isGenesisPreviewBuild())'));
  assert.ok(preview.includes('<GenesisCinematicStartup>{children}</GenesisCinematicStartup>'));
  assert.ok(preview.includes('return <LegacyBrandIntro>{children}</LegacyBrandIntro>'));
});

test('startup graphics budget and single native timeline stay bounded and non-blocking', () => {
  assert.match(scene, /STAR_BUDGET = \{ full: 78, balanced: 40, minimal: 20 \}/);
  assert.match(scene, /CINEMATIC_MS = \{ full: 1100, balanced: 950, minimal: 750 \}/);
  assert.match(scene, /classifyGenesisMemory\(Device\.totalMemory\)/);
  assert.match(scene, /STARS\.slice\(0, starCount\)/);
  assert.match(scene, /renderToHardwareTextureAndroid/);
  assert.match(scene, /React\.memo\(function CreationUniverse/);
  assert.match(scene, /!lightweight \? <Svg/);
  assert.match(scene, /isInteraction: false/);
  assert.match(scene, /if \(cinematicStarted\.current\) \{\s*phase\.setValue\(1\);\s*setHoldDone\(true\)/);
  assert.match(scene, /const motionBackup = setTimeout/);
  assert.match(scene, /clearTimeout\(motionBackup\)/);
  assert.doesNotMatch(scene, /Animated\.(parallel|sequence|delay|loop)\(/);
});

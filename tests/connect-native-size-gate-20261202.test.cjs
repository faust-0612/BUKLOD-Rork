const test=require('node:test');
const assert=require('node:assert/strict');
const {active,optimizedPackage,verifyResolved}=require('../scripts/connect-native-size-gate.cjs');
const good={EAS_BUILD_PROFILE:'connect-optimized-production',EAS_BUILD_PLATFORM:'android',BUKLOD_APP_TARGET:'connect',EXPO_PUBLIC_BUKLOD_APP_TARGET:'connect',BUKLOD_CONNECT_OPTIMIZED:'1',EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW:'false',EXPO_PUBLIC_BUKLOD_ARENA_GODOT_ENABLED:'false',EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_WORLDS:'false',EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206:'false'};
test('optimized Android profiles fail closed, unchanged profiles are untouched',()=>{
  assert.equal(active(good),true);
  assert.equal(active({...good,EAS_BUILD_PROFILE:'connect-optimized-qa-apk'}),true);
  assert.equal(active({EAS_BUILD_PROFILE:'production'}),false);
  assert.throws(()=>active({...good,EAS_BUILD_PROFILE:'production'}));
  assert.throws(()=>active({...good,BUKLOD_APP_TARGET:'main'}));
  assert.throws(()=>active({...good,EXPO_PUBLIC_BUKLOD_ARENA_GODOT_ENABLED:'true'}));
});
test('preserve dependencies and existing exclusions, exclude Godot idempotently',()=>{
  const pkg={dependencies:{'@stream-io/video-react-native-sdk':'1','@react-native-firebase/messaging':'2'},expo:{autolinking:{exclude:['original'],android:{exclude:['android-only']}}}};
  const next=optimizedPackage(pkg);
  assert.deepEqual(next.dependencies,pkg.dependencies);
  assert.deepEqual(next.expo.autolinking.android.exclude,['original','android-only','@buklod/genesis-godot','buklod-genesis-godot']);
  assert.deepEqual(optimizedPackage(next),next);
  assert.deepEqual(pkg.expo.autolinking.android.exclude,['android-only']);
});
test('verify actual autolinking result retains OTA/notifications and rejects Godot',()=>{
  const safe={modules:[{packageName:'expo-updates'},{packageName:'expo-notifications'}]};
  assert.equal(verifyResolved(safe),2);
  assert.throws(()=>verifyResolved({modules:[...safe.modules,{packageName:'@buklod/genesis-godot'}]}));
  assert.throws(()=>verifyResolved({modules:[]}));
  assert.throws(()=>verifyResolved({modules:[{packageName:'expo-updates'}]}));
});

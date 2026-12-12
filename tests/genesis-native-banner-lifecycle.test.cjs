const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {act,create}=require('react-test-renderer');
const ts=require('typescript');

test('MAIN shared banner does not block navigation or accept callbacks from retired creatives',async t=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const events=[],reservations=[],Scene=React.createContext(null);
 let focused=true,consent=true,root;
 const props={placement:'profile',placementId:'main-profile-fixture',requireViewport:false};
 const Animated={View:'AnimatedView',Value:class {setValue(){}},timing:()=>({start(){}})};
 const ports={
  react:React,
  'react-native':{Animated,AppState:{addEventListener:()=>({remove(){}})},StyleSheet:{create:x=>x},Text:'Text',View:'View'},
  'expo-router':{usePathname:()=>'/profile',useFocusEffect:fn=>{const active=React.useContext(Scene).focused;React.useLayoutEffect(()=>active?fn():undefined,[fn,active]);}},
  'react-native-google-mobile-ads':{BannerAd:'NativeBanner',BannerAdSize:{ANCHORED_ADAPTIVE_BANNER:'anchored'}},
  '@/lib/buklodAdUnits':{BUKLOD_DASHBOARD_BANNER_AD_HEIGHT:50,BUKLOD_DASHBOARD_BANNER_RESERVED_HEIGHT:62,diagnosticPlacementFor:()=> 'fixture',getBuklodBannerUnitId:()=> 'fixture-unit'},
  '@/lib/buklodAdDiagnostics':{recordBuklodAdEvent:(_slot,event)=>events.push(event)},
  '@/lib/buklodAdViewport':{useBuklodAdViewportGate:()=>({ref:null,eligible:true})},
  '@/providers/AdsProvider':{useAds:()=>({ready:true,canRequestAds:React.useContext(Scene).consent})},
  '@/providers/NetworkProvider':{useNetwork:()=>({isConnected:true,isInternetReachable:true})},
  '@/lib/buklodGlobalAdController':{
   subscribeBuklodAdSafety:()=>()=>{},getBuklodAdSafetyRevision:()=>0,
   getBuklodPassiveAdRequestWaitMs:()=>0,isBuklodPassiveAdAllowed:()=>true,
   reserveBuklodPassiveAdRequest:(...args)=>{reservations.push(args);return true;},
  },
  '@/lib/buklodAdMonetizationPolicy':{AD_SLOT_REMOUNT_COOLDOWN_MS:60_000,BANNER_RETRY_DELAYS_MS:[60_000]},
  '@/lib/buklodAdCoverageTelemetry':{useBuklodAdCoverage(){}},
 };
 const source=fs.readFileSync('src/components/BuklodAdMobBanner.tsx','utf8');
 const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const exp={};
 new Function('require','exports',js)(id=>{assert.ok(ports[id],id);return ports[id];},exp);
 const Banner=exp.default;
 const nav=()=>React.createElement('Navigate',{onPress:async()=>{focused=!focused;root.update(nav());}},React.createElement(Scene.Provider,{value:{focused,consent}},React.createElement(Banner,props)));
 await act(async()=>{root=create(nav());});
 t.after(async()=>act(async()=>root.unmount()));
 const banner=()=>root.root.findAllByType('NativeBanner');
 const old=banner()[0].props;
 assert.equal(reservations.length,1);
 await act(async()=>root.root.findByType('Navigate').props.onPress());
 assert.equal(focused,false);
 assert.equal(banner().length,0);
 await act(async()=>root.root.findByType('Navigate').props.onPress());
 assert.equal(focused,true);
 assert.equal(banner().length,1);
 assert.equal(reservations.length,2);
 const current=banner()[0].props;
 await act(async()=>{
   old.onAdLoaded();
   old.onAdImpression();
   old.onAdFailedToLoad({code:'no-fill'});
 });
 assert.deepEqual(events,['ad_request','ad_request']);
 assert.equal(banner().length,1);
 await act(async()=>{
   current.onAdLoaded();
   current.onAdImpression();
 });
 assert.equal(events.filter(e=>e==='ad_loaded').length,1);
 assert.equal(events.filter(e=>e==='ad_rendered').length,1);
 assert.equal(events.filter(e=>e==='ad_impression').length,1);

 await act(async()=>root.root.findByType('Navigate').props.onPress());
 await act(async()=>current.onAdImpression());
 assert.equal(events.filter(e=>e==='ad_impression').length,1);

 await act(async()=>root.root.findByType('Navigate').props.onPress());
 await act(async()=>banner()[0].props.onAdFailedToLoad({code:'no-fill'}));
 assert.equal(banner().length,0);
 assert.equal(root.root.findAllByType('View').length,0);
 assert.equal(events.filter(e=>e==='ad_failed').length,1);
 consent=false;
 await act(async()=>root.update(nav()));
 assert.equal(banner().length,0);
 assert.equal(reservations.length,2);
});

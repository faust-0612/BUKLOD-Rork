const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const ts = require('typescript');
const React = require('react');
const {act,create} = require('react-test-renderer');

module.exports = async function verify() {
  const src = readFileSync('src/features/season2/genesis/GenesisCinematicStartup.tsx','utf8');
  const js = ts.transpileModule(src,{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}
  }).outputText;
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  async function render({stall=false, reduce=false}={}) {
    let current=0, seq=0, listener, routeListener, hideCalls=0;
    const jobs=new Map(), durations=[];
    const timer=(fn,delay)=>{const id=++seq;jobs.set(id,{fn,when:current+delay});return id;};
    const clear=id=>jobs.delete(id);
    const mockNative = {
      Animated:{
        Value:class {setValue(){} interpolate(rules){return rules;}},
        View:'AnimatedView',
        timing(_value,params){
          let id;
          return {
            start(callback){durations.push(params.duration);id=timer(()=>callback({finished:true}),params.duration);},
            stop(){clear(id);},
          };
        },
      },
      AccessibilityInfo:{isReduceMotionEnabled:async()=>reduce,addEventListener:()=>({remove(){}})},
      AppState:{currentState:'active',addEventListener:()=>({remove(){}})},
      Dimensions:{get:()=>({width:360,height:800})},Easing:{linear:x=>x},
      Image:'Image',StatusBar:'StatusBar',StyleSheet:{create:s=>s,absoluteFill:{}},Text:'Text',View:'View',
    };
    const ports={
      react:React,'react-native':mockNative,'expo-device':{totalMemory:4e9},
      'expo-splash-screen':{hideAsync(){hideCalls++;return stall?new Promise(()=>{}):Promise.resolve();}},
      './genesisDeviceQuality':{classifyGenesisMemory:()=> 'full'},
      'react-native-svg':{__esModule:true,default:'Svg',Circle:'Circle',Defs:'Defs',Ellipse:'Ellipse',LinearGradient:'LinearGradient',Path:'Path',RadialGradient:'RadialGradient',Rect:'Rect',Stop:'Stop'},
      './genesisContract':{GENESIS_IDENTITY:{title:'Genesis',verse:'1:3'},GENESIS_PALETTE:{}},
      '@/lib/buklodStartupChrome':{
        subscribeBuklodStartupChromeReady(fn){listener=fn;return ()=>{listener=undefined;};},
        markBuklodStartupChromeReady(){listener?.();},
        subscribeBuklodStartupRouteReady(fn){routeListener=fn;return ()=>{routeListener=undefined;};},
      },
    };
    const module={exports:{}};
    new Function('require','module','exports','setTimeout','clearTimeout',js)(id=>{
      if(Object.hasOwn(ports,id)) return ports[id];
      if(id.endsWith('.png')||id.endsWith('.webp')) return id;
      throw Error('Unexpected startup dependency: '+id);
    },module,module.exports,timer,clear);
    let tree;
    async function to(target) {
      for(;;){
        const next=[...jobs].sort((a,b)=>a[1].when-b[1].when)[0];
        if(!next||next[1].when>target)break;
        current=next[1].when;
        jobs.delete(next[0]);
        await act(async()=>{next[1].fn();});
      }
      current=target;
    }
    try{
      await act(async()=>{tree=create(React.createElement(module.exports.default,null,React.createElement('AppBody')));});
      const hasChild=()=>tree.root.findAllByType('AppBody').length===1;
      const splash=()=>tree.root.findAllByType('AnimatedView').find(x=>x.props.accessibilityElementsHidden);
      assert.equal(hasChild(),false);
      const flare=tree.root.findAllByType('Image').find(x=>x.props.source.endsWith('kenney-flare-01.webp'));
      assert.equal(flare.props.fadeDuration,0);
      assert.equal(flare.parent.props.pointerEvents,'none');
      assert.deepEqual(flare.parent.props.style[1].opacity.inputRange,[0,.12,.35,.7,1]);
      const logo=tree.root.findAllByType('Image').find(x=>x.props.source.endsWith('genesis-green-b-transparent.png'));
      await act(async()=>{logo.props.onLoadEnd();});
      assert.equal(hideCalls,1);
      assert.equal(logo.props.fadeDuration,0);
      if(stall){
        assert.equal(hasChild(),false);
        await to(1199);
        assert.equal(hasChild(),false);
        await to(1200);
      }
      assert.equal(hasChild(),true);
      assert.ok(splash(),'keep the overlay until readiness is signaled');
      await act(async()=>listener());
      const revealMs=reduce?180:1100, fadeMs=reduce?100:180;
      const motionComplete=(stall?1200:0)+revealMs;
      await to(motionComplete);
      assert.ok(splash(),'chrome alone must not reveal an unresolved route');
      await act(async()=>routeListener());
      const finished=motionComplete+fadeMs;
      await to(finished-1);
      assert.ok(splash());
      await to(finished);
      assert.equal(splash(),undefined);
      assert.deepEqual(durations,[revealMs,fadeMs]);
      assert.equal(hideCalls,1);
    }finally{
      if(tree)await act(async()=>tree.unmount());
      assert.equal(jobs.size,0,'timers must be cleared on unmount');
    }
  }
  try{
    await render();
    await render({stall:true,reduce:true});
  }finally{globalThis.IS_REACT_ACT_ENVIRONMENT=previous;}
};

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {act,create} = require('react-test-renderer');
const React = require('react');
const ts = require('typescript');

module.exports = async function verify() {
  const metrics = require('../src/lib/buklodVisual.ts').buklodVisual;
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const src = readFileSync('src/components/BuklodStoryCommentsButton.tsx','utf8');
  const js = ts.transpileModule(src,{compilerOptions:{
    module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.React, esModuleInterop:true,
  }}).outputText;
  const module = {exports:{}};
  const ports = {
    react:React,
    'react-native':{Pressable:'Pressable',View:'View',StyleSheet:{create:s=>s}},
    '@expo/vector-icons':{MaterialCommunityIcons:'Icon'},
    '@/lib/buklodVisual':{buklodVisual:metrics},
  };
  new Function('require','module','exports',js)(id=>{
    assert.ok(Object.hasOwn(ports,id));
    return ports[id];
  },module,module.exports);
  let tree, taps=0;
  try {
    for(const footerHeight of [40,58]){
      const element=React.createElement(module.exports.default,{footerHeight,onPress:()=>taps++});
      await act(async()=>{if(!tree) tree=create(element); else tree.update(element);});
      const target=tree.root.findByType('Pressable');
      const style=Object.assign({},...target.props.style);
      assert.equal(target.props.accessibilityRole,'button');
      assert.equal(target.props.accessibilityLabel,'Open story comments');
      assert.ok(style.width>=48 && style.height>=48);
      assert.ok(style.bottom>footerHeight,'target must clear the author footer');
      assert.equal(style.right+style.width/2,24,'visual center must not change');
      const glyph=tree.root.findByType('View');
      assert.equal(glyph.props.style.width,38);
      assert.equal(glyph.props.pointerEvents,'none');
      assert.equal(glyph.props.importantForAccessibility,'no-hide-descendants');
      await act(async()=>target.props.onPress());
    }
    assert.equal(taps,2);
  } finally {
    if(tree) await act(async()=>tree.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT=previous;
  }
};

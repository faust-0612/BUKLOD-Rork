const {withDangerousMod}=require('@expo/config-plugins');
const path=require('node:path');
module.exports=config=>withDangerousMod(config,['android',async c=>{
  if(c.android?.versionCode!==33||c.runtimeVersion!=='2.0.6-genesis-observer-33')
    throw Error('Wrong telemetry build');
  const root=path.dirname(require.resolve('expo-updates/package.json',{paths:[c.modRequest.projectRoot]}));
  require('./instrument.cjs').instrument(root);
  return c;
}]);

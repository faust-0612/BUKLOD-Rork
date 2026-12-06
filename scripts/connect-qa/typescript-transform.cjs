const ts = require('typescript');
// Jest's factory mocks in these suites must be registered before imports.
// Transpile the original test files without altering their assertions.
function hoistMockFactories(context) {
  return source => {
    if (!source.fileName.endsWith('.test.ts')) return source;
    const first=[], rest=[];
    for(const statement of source.statements){
      const e=ts.isExpressionStatement(statement)&&statement.expression;
      if(e&&ts.isCallExpression(e)&&ts.isPropertyAccessExpression(e.expression)&&
         ts.isIdentifier(e.expression.expression)&&e.expression.expression.text==='jest'&&
         e.expression.name.text==='mock') first.push(statement);
      else rest.push(statement);
    }
    return context.factory.updateSourceFile(source,[...first,...rest]);
  };
}
module.exports={process(source,filename){
 const result=ts.transpileModule(source,{fileName:filename.replace(/\.mjs$/,'.js'),compilerOptions:{
   target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
   sourceMap:true,allowJs:true
 },transformers:{before:[hoistMockFactories]}});
 return {code:result.outputText,map:result.sourceMapText};
}};

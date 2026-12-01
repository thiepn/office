import {createTypstCompiler,CompileFormatEnum} from '@myriaddreamin/typst.ts/compiler';
import {loadFonts,withAccessModel,withPackageRegistry} from '@myriaddreamin/typst.ts/dist/esm/options.init.mjs';
import * as wrapper from '@myriaddreamin/typst-ts-web-compiler';
globalThis.runOfficePdfProbe=async(source)=>{
 const compiler=createTypstCompiler();
 await compiler.init({
  getWrapper:async()=>wrapper,
  getModule:()=>new URL('/compiler.wasm',location.href).href,
  beforeBuild:[withAccessModel({getMTime:()=>undefined,isFile:()=>false,getRealPath:path=>path,readAll:()=>undefined}),withPackageRegistry({resolve:()=>{throw Error('External package access is prohibited');}}),loadFonts(['/latin.ttf','/math.otf','/cjk.ttc'].map(p=>new URL(p,location.href).href),{assets:false})]
 });
 compiler.addSource('/main.typ',source);
 const result=await compiler.compile({mainFilePath:'/main.typ',format:CompileFormatEnum.pdf,inputs:{}});
 if(!(result.result instanceof Uint8Array)||result.result.length<100)throw Error('Compiler did not return PDF bytes: '+JSON.stringify(result.diagnostics??[]));
 return Array.from(result.result);
};

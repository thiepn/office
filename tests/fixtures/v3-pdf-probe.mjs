import {createTypstCompiler,CompileFormatEnum} from '@myriaddreamin/typst.ts/compiler';
import {withAccessModel,withPackageRegistry} from '@myriaddreamin/typst.ts/dist/esm/options.init.mjs';
import * as wrapper from '@myriaddreamin/typst-ts-web-compiler';
globalThis.runOfficePdfProbe=async(input)=>{
 const {source,assets={}}=typeof input==='string'?{source:input}:input;
 // Pinned v0.7.0 init contract: a custom font-loader stage can add raw
 // bytes directly and disable default asset fetching. Avoid the upstream
 // Node-oriented dynamic-import fallback altogether.
 const localFonts=async(_mark,{builder})=>{
  for(const path of ["/latin.ttf","/latin-bold.ttf","/latin-italic.ttf","/latin-bolditalic.ttf","/sans.ttf","/sans-bold.ttf","/sans-italic.ttf","/sans-bolditalic.ttf","/mono.ttf","/mono-bold.ttf","/mono-italic.ttf","/mono-bolditalic.ttf","/cjk-bold.ttc","/math.otf","/cjk.ttc"]){
   const response=await fetch(new URL(path,location.href),{redirect:'error'});
   if(!response.ok)throw Error('Local font unavailable: '+path);
   await builder.add_raw_font(new Uint8Array(await response.arrayBuffer()));
  }
 };
 localFonts._kind='fontLoader';localFonts._preloadRemoteFontOptions={assets:false};
 const compiler=createTypstCompiler();
 await compiler.init({
  getWrapper:async()=>wrapper,
  getModule:()=>new URL('/compiler.wasm',location.href).href,
  beforeBuild:[withAccessModel({getMTime:()=>undefined,isFile:()=>false,getRealPath:path=>path,readAll:()=>undefined}),withPackageRegistry({resolve:()=>{throw Error('External package access is prohibited');}}),localFonts]
 });
 for(const [path,bytes] of Object.entries(assets)){if(!/^assets\/image-[0-9]+\.(png|jpg)$/.test(path))throw Error('Unapproved asset path');compiler.mapShadow('/'+path,Uint8Array.from(bytes));}
 compiler.addSource('/main.typ',source);
 const result=await compiler.compile({mainFilePath:'/main.typ',format:CompileFormatEnum.pdf,inputs:{}});
 if(!(result.result instanceof Uint8Array)||result.result.length<100)throw Error('Compiler did not return PDF bytes: '+JSON.stringify(result.diagnostics??[]));
 return Array.from(result.result);
};

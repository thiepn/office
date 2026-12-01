// Bundled only by the locked build. A fresh dedicated worker per compilation.
// It has no document DB, no Account session, no remote package/file resolver.
import {createTypstCompiler,CompileFormatEnum} from '@myriaddreamin/typst.ts/compiler';
import {withAccessModel,withPackageRegistry} from '@myriaddreamin/typst.ts/dist/esm/options.init.mjs';
import * as wrapper from '@myriaddreamin/typst-ts-web-compiler';
const assets=__OFFICE_PDF_ASSETS__,maxSource=4000000,maxImages=16000000,maxPdf=64000000;
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
async function hash(b){return hex(await crypto.subtle.digest('SHA-256',b));}
async function load(name){
 const a=assets[name];if(!a)throw Error('Unapproved compiler asset.');
 const out=new Uint8Array(a.bytes);let offset=0;
 for(let i=0;i<a.parts.length;i++){
  const p=a.parts[i],url=new URL(name+'.part'+i,import.meta.url);
  const response=await fetch(url,{credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('Local compiler asset unavailable: '+name);
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==p.bytes||await hash(bytes)!==p.sha256)throw Error('Compiler asset integrity mismatch: '+name);
  out.set(bytes,offset);offset+=bytes.length;
 }
 if(offset!==a.bytes||await hash(out)!==a.sha256)throw Error('Compiler binary integrity mismatch: '+name);
 return out;
}
let started=false;
self.onmessage=async({data})=>{
 if(started)return;started=true;
 try{
  if(!data||data.type!=='compile'||typeof data.source!=='string'||new TextEncoder().encode(data.source).length>maxSource||!Array.isArray(data.images)||data.images.length>512)throw Error('Invalid local PDF compilation request.');
  let total=0;const paths=new Set();
  for(const image of data.images){
   if(!image||!/^assets\/image-[1-9][0-9]*\.(png|jpg)$/.test(image.path)||paths.has(image.path)||!(image.bytes instanceof Uint8Array)||(total+=image.bytes.length)>maxImages)throw Error('Invalid publication image assets.');
   paths.add(image.path);
  }
  self.postMessage({type:'progress',stage:'Loading local compiler and fonts…'});
  const wasm=await load('compiler.wasm');
  const localFonts=async(_mark,{builder})=>{
   for(const name of Object.keys(assets).filter(n=>n!=='compiler.wasm'))await builder.add_raw_font(await load(name));
  };
  localFonts._kind='fontLoader';localFonts._preloadRemoteFontOptions={assets:false};
  const compiler=createTypstCompiler();
  await compiler.init({getWrapper:async()=>wrapper,getModule:()=>wasm,beforeBuild:[
   withAccessModel({getMTime:()=>undefined,isFile:()=>false,getRealPath:path=>path,readAll:()=>undefined}),
   withPackageRegistry({resolve:()=>{throw Error('External package access is prohibited');}}),localFonts
  ]});
  self.postMessage({type:'progress',stage:'Compiling PDF locally…'});
  for(const image of data.images)compiler.mapShadow('/'+image.path,image.bytes);
  compiler.addSource('/main.typ',data.source);
  const result=await compiler.compile({mainFilePath:'/main.typ',format:CompileFormatEnum.pdf,inputs:{}});
  const pdf=result.result;
  if(!(pdf instanceof Uint8Array)||pdf.length<100||pdf.length>maxPdf||new TextDecoder().decode(pdf.subarray(0,5))!=='%PDF-'){
   const diagnostics=(result.diagnostics??[]).slice(0,6).map(d=>String(d.message??d).slice(0,300)).join(' · ');
   throw Error('PDF compilation failed. '+diagnostics);
  }
  // Transfer independent bytes, then the client terminates the worker.
  const bytes=pdf.slice();self.postMessage({type:'result',bytes},[bytes.buffer]);
 }catch(e){self.postMessage({type:'error',message:String(e?.message??e).slice(0,2200)});}
};

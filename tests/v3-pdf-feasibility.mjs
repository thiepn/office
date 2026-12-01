// Isolated development probe; never shipped in the production package.
import {build} from 'esbuild';
import {chromium,firefox,webkit} from 'playwright';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile,copyFile,mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
const prefix=resolve(process.argv[2]??'.'),output=resolve(process.argv[3]??'v3-pdf-evidence');
const root=await mkdtemp(join(tmpdir(),'office-v3-pdf-'));
await mkdir(output,{recursive:true});
const source=await readFile(new URL('./fixtures/v3-pdf-probe.typ',import.meta.url),'utf8');
const font=(name)=>execFileSync('fc-match',['-f','%{file}',name],{encoding:'utf8'}).trim();
const sources={
 'latin.ttf':font('DejaVu Serif'),
 'math.otf':font('Latin Modern Math'),
 'cjk.ttc':font('Noto Serif CJK KR'),
 'compiler.wasm':join(prefix,'node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm')
};
let server;
try{
 for(const [name,path] of Object.entries(sources))await copyFile(path,join(root,name));
 // wasm-bindgen's pinned glue calls Function("return this") for global discovery.
 // Replace only that specific import with an equivalent constant function;
 // reject all other source strings, retain the original CSP, and fail if the
 // expected upstream pattern changes. This is a feasibility-only transformation.
 let patched=0;
 const noDynamicEvaluation={name:'bounded-wasm-bindgen-global',setup(build){
  build.onLoad({filter:/typst_ts_web_compiler(?:_bg)?\.js$/},async args=>{
   if(!args.path.includes('/@myriaddreamin/typst-ts-web-compiler/'))return;
   let source=await readFile(args.path,'utf8');
   const pattern=/new Function\((getStringFromWasm0\([^()]*\))\)/g;
   source=source.replace(pattern,(_,expression)=>{
    patched++;
    return '((code)=>{if(code.trim()!=="return this"&&code.trim()!=="return this;")throw Error("Unexpected dynamic compiler glue: "+code.slice(0,120));return function(){return globalThis;};})('+expression+')';
   });
   return {contents:source,loader:'js'};
  });
 }};
 await build({entryPoints:['tests/fixtures/v3-pdf-probe.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:join(root,'probe.js'),nodePaths:[join(prefix,'node_modules')],plugins:[noDynamicEvaluation]});
 if(patched!==1)throw Error('Expected exactly one pinned compiler global-discovery shim, found '+patched);
 console.log('Applied one bounded compiler global-discovery shim; no unsafe-eval permission.');
 await writeFile(join(root,'index.html'),'<!doctype html><meta charset="utf-8"><title>Office PDF feasibility</title><script type="module" src="/probe.js"></script><p>Compiler fixture</p>');
 const types={'/':'text/html','/probe.js':'text/javascript','/compiler.wasm':'application/wasm','/latin.ttf':'font/ttf','/math.otf':'font/otf','/cjk.ttc':'font/collection'};
 const csp="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; font-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
 server=createServer(async(req,res)=>{
  try{
   if(req.method!=='GET'||!Object.hasOwn(types,req.url)){res.writeHead(404);res.end();return;}
   res.writeHead(200,{'Content-Type':types[req.url],'Content-Security-Policy':csp,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(await readFile(join(root,req.url==='/'?'index.html':req.url.slice(1))));
  }catch{res.writeHead(500);res.end();}
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
 const origin='http://127.0.0.1:'+server.address().port;
 for(const [name,engine] of Object.entries({chromium,firefox,webkit})){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage();const external=[],errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   await page.route('**/*',route=>{
    if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort();}
    return route.continue();
   });
   await page.goto(origin);await page.waitForFunction(()=>typeof globalThis.runOfficePdfProbe==='function',{},{timeout:20000});
   const pdf=Uint8Array.from(await page.evaluate(text=>globalThis.runOfficePdfProbe(text),source));
   if(external.length||errors.length)throw Error(name+' unexpected network/errors: '+JSON.stringify({external,errors}));
   if(new TextDecoder().decode(pdf.slice(0,5))!=='%PDF-')throw Error('Invalid PDF signature');
   await writeFile(join(output,name+'.pdf'),pdf);
   console.log(name+' PDF bytes: '+pdf.length);
  }finally{await browser.close();}
 }
}finally{
 if(server)await new Promise(ok=>server.close(ok));
 await rm(root,{recursive:true,force:true});
}

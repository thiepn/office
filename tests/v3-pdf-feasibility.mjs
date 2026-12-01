// Isolated development probe; never shipped in the production package.
import {build} from 'esbuild';
import {chromium,firefox,webkit} from 'playwright';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile,copyFile,mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {officeTypstProject,officeTypstFixture} from './fixtures/v3-office-typst-fixture.mjs';
import {create} from '../assets/model.js';
import {createManuscript,reviseManuscript} from '../assets/v3/manuscript-model.js';
import {exportManuscriptProject} from '../assets/v3/manuscript-export.js';
const prefix=resolve(process.argv[2]??'.'),output=resolve(process.argv[3]??'v3-pdf-evidence');
const root=await mkdtemp(join(tmpdir(),'office-v3-pdf-'));
await mkdir(output,{recursive:true});
const project=officeTypstProject(),officeInput={source:project.source,assets:Object.fromEntries(Object.entries(project.assets).map(([k,v])=>[k,Array.from(v)]))};
await writeFile(join(output,'office-generated.typ'),project.source);
const date='2026-01-01T00:00:00Z',first=create('fixture-chapter-a','First chapter','',date,officeTypstFixture,true),second=create('fixture-chapter-b','Second chapter','',date,officeTypstFixture,true);
const manuscript=reviseManuscript(createManuscript('fixture-project','Combined manuscript',date),{template:'article',chapterIds:[first.id,second.id]},date);
const assembled=await exportManuscriptProject({project:manuscript,records:[first,second]});
const manuscriptInput={source:assembled.source,assets:Object.fromEntries(Object.entries(assembled.assets).map(([k,v])=>[k,Array.from(v)]))};
await writeFile(join(output,'manuscript-generated.typ'),assembled.source);
await writeFile(join(output,'manuscript-manifest.json'),JSON.stringify(assembled.manifest,null,2));
const source=await readFile(new URL('./fixtures/v3-pdf-probe.typ',import.meta.url),'utf8');
const font=(name)=>execFileSync('fc-match',['-f','%{file}',name],{encoding:'utf8'}).trim();
const sources={
 'latin.ttf':font('DejaVu Serif'),
 "latin-bold.ttf":font("DejaVu Serif:style=Bold"),
 "latin-italic.ttf":font("DejaVu Serif:style=Italic"),
 "latin-bolditalic.ttf":font("DejaVu Serif:style=Bold Italic"),
 "sans.ttf":font("DejaVu Sans:style=Book"),
 "sans-bold.ttf":font("DejaVu Sans:style=Bold"),
 "sans-italic.ttf":font("DejaVu Sans:style=Oblique"),
 "sans-bolditalic.ttf":font("DejaVu Sans:style=Bold Oblique"),
 "mono.ttf":font("DejaVu Sans Mono:style=Book"),
 "mono-bold.ttf":font("DejaVu Sans Mono:style=Bold"),
 "mono-italic.ttf":font("DejaVu Sans Mono:style=Oblique"),
 "mono-bolditalic.ttf":font("DejaVu Sans Mono:style=Bold Oblique"),
 "cjk-bold.ttc":font("Noto Serif CJK KR:style=Bold"),
 'math.otf':'/usr/share/texmf/fonts/opentype/public/lm-math/latinmodern-math.otf',
 'cjk.ttc':font('Noto Serif CJK KR'),
 'compiler.wasm':join(prefix,'node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm')
};
let server;
try{
 for(const [name,path] of Object.entries(sources)){
  if(name.endsWith('.ttf')||name.endsWith('.otf')||name.endsWith('.ttc'))console.log('Local font '+name+': '+execFileSync('fc-scan',['--format','%{family}\n',path],{encoding:'utf8'}).trim());
  await copyFile(path,join(root,name));
 }
 // The pinned glue's observed dynamic function bodies are "return 0" and "return true".
 // Replace only that specific import with an equivalent constant function;
 // reject all other source strings, retain the original CSP, and fail if the
 // expected upstream pattern changes. This is a feasibility-only transformation.
 const built=await build({entryPoints:['tests/fixtures/v3-pdf-probe.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,outfile:join(root,'probe.js'),nodePaths:[join(prefix,'node_modules')]});
 if(built.outputFiles.length!==1)throw Error('Unexpected compiler probe output.');
 let js=built.outputFiles[0].text;
 // Inspect the exact named wasm import observed in the original CSP failure.
 // The replacement is deliberately applied to the bundled output, not a
 // guessed upstream filename. Only one Function constructor is permitted.
 const anchor='__wbg_new_no_args_cb138f77cf6151ee';
 const at=js.indexOf(anchor);
 if(at<0||js.indexOf(anchor,at+anchor.length)>=0)throw Error('Expected exactly one pinned constant-function import.');
 const region=js.slice(at,at+600);
 const pattern=/new Function\(\s*(getStringFromWasm\d*\(\s*[\w$]+\s*,\s*[\w$]+\s*\))\s*\)/;
 const match=pattern.exec(region);
 if(!match)throw Error('Unexpected pinned import body: '+region.slice(0,320));
 const replacement="((code)=>{const s=code.trim();if(s===\"return 0\"||s===\"return 0;\")return function(){return 0;};if(s===\"return true\"||s===\"return true;\")return function(){return true;};if(s===\"throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()')\"||s===\"throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()');\")return function(){throw Error(\"Dummy AccessModel invoked; local access model must be configured.\");};if(s===\"throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()')\"||s===\"throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()');\")return function(){throw Error(\"Dummy Registry invoked; package access is prohibited.\");};throw Error(\"Unexpected dynamic compiler glue: \"+code.slice(0,200));})("+match[1]+')';
 const offset=at+match.index;
 js=js.slice(0,offset)+replacement+js.slice(offset+match[0].length);
 // A second pinned import was observed invoking Function with arguments.
 // Diagnostic replacement only: log its bounded signature and reject it,
 // rather than enabling evaluation or guessing the requested semantics.
 const argAnchor='__wbg_new_with_args_df9e7125ffe55248',argAt=js.indexOf(argAnchor);
 if(argAt<0||js.indexOf(argAnchor,argAt+argAnchor.length)>=0)throw Error('Expected exactly one pinned argument-function import.');
 const argRegion=js.slice(argAt,argAt+800);
 const argPattern=/new Function\(\s*(getStringFromWasm\d*\(\s*[\w$]+\s*,\s*[\w$]+\s*\))\s*,\s*(getStringFromWasm\d*\(\s*[\w$]+\s*,\s*[\w$]+\s*\))\s*\)/;
 const argMatch=argPattern.exec(argRegion);
 if(!argMatch)throw Error('Unexpected pinned argument import body: '+argRegion.slice(0,350));
 const argOffset=argAt+argMatch.index;
 const argReplacement='((params,body)=>{if(params.trim()==="path"&&(body.trim()==="return path"||body.trim()==="return path;"))return function(path){return path;};throw Error("Unapproved dynamic compiler argument function: "+JSON.stringify({params:params.slice(0,100),body:body.slice(0,200)}));})('+argMatch[1]+','+argMatch[2]+')';
 js=js.slice(0,argOffset)+argReplacement+js.slice(argOffset+argMatch[0].length);
 await writeFile(join(root,'probe.js'),js);
 console.log('Applied one bounded compiler constant-function shim; no unsafe-eval permission.');
 await writeFile(join(root,'index.html'),'<!doctype html><meta charset="utf-8"><title>Office PDF feasibility</title><script type="module" src="/probe.js"></script><p>Compiler fixture</p>');
 const types={'/':'text/html','/probe.js':'text/javascript',...Object.fromEntries(Object.keys(sources).map(n=>['/'+n,n.endsWith('.wasm')?'application/wasm':n.endsWith('.ttf')?'font/ttf':n.endsWith('.otf')?'font/otf':'font/collection']))};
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
   const office=Uint8Array.from(await page.evaluate(input=>globalThis.runOfficePdfProbe(input),officeInput));
   if(external.length||errors.length||new TextDecoder().decode(office.slice(0,5))!=='%PDF-')throw Error('Office projection failed '+name);
   await writeFile(join(output,name+'-office.pdf'),office);console.log(name+' generated Office PDF bytes: '+office.length);
   const combined=Uint8Array.from(await page.evaluate(input=>globalThis.runOfficePdfProbe(input),manuscriptInput));
   if(external.length||errors.length||new TextDecoder().decode(combined.slice(0,5))!=='%PDF-')throw Error('Manuscript projection failed '+name);
   await writeFile(join(output,name+'-manuscript.pdf'),combined);console.log(name+' combined manuscript PDF bytes: '+combined.length);
  }finally{await browser.close();}
 }
}finally{
 if(server)await new Promise(ok=>server.close(ok));
 await rm(root,{recursive:true,force:true});
}

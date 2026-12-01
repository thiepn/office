import {build} from 'esbuild';
import {readFile,writeFile,mkdir,readdir,rm,rename,mkdtemp} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fontSources,runtimeRoot,chunkLimit,assetLimit,licenseNames,validateRuntimeManifest} from './pdf-runtime-contract.mjs';
import {patchTypstGlue} from './patch-typst-glue.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),prefix=join(root,'compiler'),nodeModules=join(prefix,'node_modules'),target=join(root,runtimeRoot);
const lock=await readFile(join(prefix,'package-lock.json')),pins=JSON.parse(await readFile(join(prefix,'font-packages.json'),'utf8'));
const binaryPins=JSON.parse(await readFile(join(prefix,'binary-hashes.json'),'utf8'));
const digest=b=>createHash('sha256').update(b).digest('hex'),meta=b=>({bytes:b.length,sha256:digest(b)});
for(const [pkg,version] of Object.entries(pins)){
 const actual=execFileSync('dpkg-query',['-W','-f=${Version}',pkg],{encoding:'utf8'}).trim();
 if(actual!==version)throw Error('Unqualified font package '+pkg+': '+actual+' expected '+version);
}
await mkdir(dirname(target),{recursive:true});const out=await mkdtemp(join(dirname(target),'.pdf-runtime-build-'));
try{
 const assets={};
 for(const [name,path] of Object.entries({'compiler.wasm':join(nodeModules,'@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm'),...fontSources})){
  const bytes=await readFile(path),parts=[];
  if(binaryPins[name]?.bytes!==bytes.length||binaryPins[name]?.sha256!==digest(bytes))throw Error('Unqualified compiler/font binary: '+name);
  for(let at=0;at<bytes.length;at+=chunkLimit){
   const part=bytes.subarray(at,at+chunkLimit);await writeFile(join(out,name+'.part'+parts.length),part,{flag:'wx'});parts.push(meta(part));
  }
  assets[name]={...meta(bytes),parts};
 }
 const licenses={};
 for(const [name,pkg] of Object.entries({'license-dejavu-core.txt':'fonts-dejavu-core','license-dejavu-extra.txt':'fonts-dejavu-extra','license-lmodern.txt':'fonts-lmodern','license-noto-cjk.txt':'fonts-noto-cjk'})){
  const bytes=await readFile('/usr/share/doc/'+pkg+'/copyright');await writeFile(join(out,name),bytes,{flag:'wx'});licenses[name]=meta(bytes);
 }
 for(const [name,pkg] of Object.entries({'license-typst-ts.txt':'@myriaddreamin/typst.ts','license-typst-compiler.txt':'@myriaddreamin/typst-ts-web-compiler','license-idb.txt':'idb'})){
  const dir=join(nodeModules,pkg),names=(await readdir(dir)).filter(n=>/^(licen[cs]e|notice|copying)([._-].*)?$/i.test(n)).sort();
  const bundled=names.some(n=>/^licen[cs]e|^copying/i.test(n));
  if(!bundled&&pkg!=='@myriaddreamin/typst-ts-web-compiler')throw Error('No bundled license in '+pkg);
  const notices=await Promise.all(names.map(async n=>Buffer.concat([Buffer.from(pkg+' / '+n+'\n'),await readFile(join(dir,n)),Buffer.from('\n\n')])));
  if(!bundled){
   notices.unshift(Buffer.concat([Buffer.from('Upstream release v0.7.0, commit 0501ced21131dccc68d12c5602cdb20909a52541. Office modifies two generated dynamic-function imports using restricted static replacements.\n\n'),await readFile(join(prefix,'licenses/typst-ts-LICENSE.txt'))]));
  }
  const bytes=Buffer.concat(notices);
  await writeFile(join(out,name),bytes,{flag:'wx'});licenses[name]=meta(bytes);
 }
 const built=await build({entryPoints:[join(root,'assets/v3/pdf-worker.js')],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,outfile:join(out,'worker.js'),nodePaths:[nodeModules],define:{__OFFICE_PDF_ASSETS__:JSON.stringify(assets)}});
 if(built.outputFiles.length!==1)throw Error('Unexpected compiler worker bundle.');
 const worker=Buffer.from(patchTypstGlue(built.outputFiles[0].text));await writeFile(join(out,'worker.js'),worker,{flag:'wx'});
 const manifest={version:1,lockHash:digest(lock),assets,licenses,worker:meta(worker)};const expected=validateRuntimeManifest(manifest);
 await writeFile(join(out,'runtime-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 for(const [name,info] of Object.entries(expected))if(info.bytes>assetLimit||digest(await readFile(join(out,name)))!==info.sha256)throw Error('Invalid packaged PDF asset '+name);
 // Only replace generated build output, not document storage or repository source.
 await rm(target,{recursive:true,force:true});await rename(out,target);
 console.log('OFFICE_PDF_RUNTIME_MANIFEST='+JSON.stringify(manifest));
 console.log('PASS: locked compiler, '+Object.keys(assets).length+' binaries, '+Object.keys(licenses).length+' license files, '+Object.keys(expected).length+' static assets.');
}finally{await rm(out,{recursive:true,force:true});}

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
 // Source obligation from the pinned upstream Cargo.lock, not the npm tree.
 // Distribute the complete original crate archive alongside executable bytes.
 const optionExtHash='04744f49eae99ab78e0d5c0b603ab218f515ea8cfe5a456d7629ad883a3b6e7d';
 const optionExtName='source-option-ext-0.2.0.crate';
 const sourceResponse=await fetch('https://static.crates.io/crates/option-ext/option-ext-0.2.0.crate',{redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!sourceResponse.ok)throw Error('MPL-2.0 source archive unavailable: '+sourceResponse.status);
 const sourceBytes=Buffer.from(await sourceResponse.arrayBuffer());
 if(!sourceBytes.length||sourceBytes.length>1024*1024||digest(sourceBytes)!==optionExtHash)throw Error('Unqualified option-ext source archive');
 await writeFile(join(out,optionExtName),sourceBytes,{flag:'wx'});licenses[optionExtName]=meta(sourceBytes);
 const compilerNoticePath=join(out,'license-typst-compiler.txt');
 const compilerNotice=Buffer.concat([await readFile(compilerNoticePath),Buffer.from('\n\nSource-derived dependency notice: option-ext 0.2.0 (MPL-2.0). The complete unmodified published crate source, including its license, is distributed with this executable as '+optionExtName+'. SHA-256: '+optionExtHash+'. The same version is available at https://docs.rs/crate/option-ext/0.2.0/source/. This source is provided under the MPL-2.0. Other embedded dependency notices remain subject to the source-license audit.\n')]);
 await writeFile(compilerNoticePath,compilerNotice);licenses['license-typst-compiler.txt']=meta(compilerNotice);
 // Preserve exact published sources for the three crates lacking separate
 // license files and both krilla crates whose NOTICE identifies MPL-derived code.
 const additionalSources=[["fxhash","0.2.1","c31b6d751ae2c7f11320402d34e41349dd1016f8d5d45e48c4312bc8625af50c"],["glidesort","0.1.2","f2e102e6eb644d3e0b186fc161e4460417880a0a0b87d235f2e5b8fb30f2e9e0"],["seahash","4.1.0","1c107b6f4780854c8b126e228ea8869f4d7b71260f962fefb57b996b8959ba6b"],["krilla","0.6.0","a0ddfec86fec13d068075e14f22a7e217c281f3ed69ddcb427bf3f5d504fd674"],["krilla-svg","0.3.0","f485e1a850201a01dcd8d73e7cf09f2cd4c4cc85c2cd296359094d49336d8ef7"]];
 for(const [name,version,expected] of additionalSources){
  const filename='source-'+name+'-'+version+'.crate';
  const response=await fetch('https://static.crates.io/crates/'+name+'/'+name+'-'+version+'.crate',{redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Required compiler source unavailable: '+name);
  const bytes=Buffer.from(await response.arrayBuffer());
  if(!bytes.length||bytes.length>25*1024*1024||digest(bytes)!==expected)throw Error('Unqualified compiler source archive: '+name);
  await writeFile(join(out,filename),bytes,{flag:'wx'});licenses[filename]=meta(bytes);
 }
 const supplemental=Buffer.from('\nAdditional source-form material: '+additionalSources.map(([name,version,sha])=>'source-'+name+'-'+version+'.crate (SHA-256 '+sha+')').join('; ')+'. The krilla family upstream NOTICE describes code adapted from MPL-licensed resvg. The original corresponding published crate sources are provided without Office modifications; the MPL-2.0 text is in the option-ext archive and the Rust dependency notice bundle. Review of the exact adapted files and all missing upstream attributions remains necessary. The source archives do not establish binary linkage.\n');
 const combinedNotice=Buffer.concat([await readFile(compilerNoticePath),supplemental]);await writeFile(compilerNoticePath,combinedNotice);licenses['license-typst-compiler.txt']=meta(combinedNotice);
 const noticeDir=process.env.OFFICE_COMPILER_NOTICE_DIR;
 if(!noticeDir)throw Error('Set OFFICE_COMPILER_NOTICE_DIR to the pinned source-derived inventory directory.');
 const noticeBundleName='license-rust-dependencies.txt';
 execFileSync('python3',[join(root,'scripts/package-compiler-notices.py'),noticeDir,join(out,noticeBundleName)],{stdio:'inherit'});
 const noticeBundle=await readFile(join(out,noticeBundleName));licenses[noticeBundleName]=meta(noticeBundle);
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

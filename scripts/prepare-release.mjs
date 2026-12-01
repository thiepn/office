import {mkdir,readFile,writeFile,copyFile,lstat,readdir} from 'node:fs/promises';
import {resolve,join,dirname,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {runtimeRoot,validateRuntimeManifest} from './pdf-runtime-contract.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const releaseFiles=Object.freeze(['index.html','docs/index.html','auth/callback/index.html','assets/office.css','assets/boot.js','assets/callback.js','assets/app.js','assets/account-store.js','assets/account-activation.js','assets/authoring-format.js','assets/academic-format.js','assets/equation-format.js','assets/hub-export.js','assets/guest-backup.js','assets/markdown-export.js','assets/page-format.js','assets/word-format.js','assets/incremental-sync.js','assets/migration-panel.js','assets/migration-preview.js','assets/migration-recovery.js','assets/model.js','assets/portable-backup.js','assets/research-format.js','assets/rich-format.js','assets/store.js','assets/sync-contract.js','assets/visual.js','assets/workspace-session.js','assets/structured-bundle.js','assets/account-bundle.js','assets/v3/database.js','assets/v3/legacy-bridge.js','assets/v3/native-document.js','assets/v3/styles.js','assets/v3/drafts.js','assets/v3/recovery-reader.js','assets/v3/recovery-ui.js','recovery/index.html','assets/v3/workspace-archive.js','assets/v3/revision-history.js','assets/v3/paragraph-presets.js','assets/v3/manuscript-model.js','assets/v3/manuscript-export.js','assets/v3/manuscript-ui.js','assets/v3/typst-export.js','assets/v3/typst-math.js','assets/v3/pdf-client.js','assets/v3/offline-client.js','assets/v3/source-library.js']);
export const workerCsp="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
export const headers="/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://hycegznamzjhwinegaai.supabase.co; frame-src https://account.thiepn.dev; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; worker-src 'self'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Cache-Control: no-cache\n\n/assets/v3/pdf-runtime/worker.js\n  ! Content-Security-Policy\n  Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'\n";
const digest=b=>createHash('sha256').update(b).digest('hex');
export async function prepareRelease({source=root,destination,sha}){
 if(!/^[a-f0-9]{40}$/.test(sha??''))throw Error('Exact source SHA required.');
 if(!destination)throw Error('Fresh output directory required.');
 const out=resolve(destination),src=resolve(source);
 if(out===src||out.startsWith(src+'/')&&relative(src,out).split('/')[0]!=='dist')throw Error('Use an external fresh directory or dist.');
 const boot=await readFile(join(src,'assets/boot.js'),'utf8'),callback=await readFile(join(src,'assets/callback.js'),'utf8'),runtime=await readFile(join(src,'assets/account-runtime.ts'),'utf8');
 if(!boot.includes('startOffice(null)')||/completeCallback\s*\(/.test(callback)||!runtime.includes('LIVE_ACCOUNT_ENABLED=false'))throw Error('Guest release boundary changed.');
 // Refuse existing output, including symlinks; never delete a directory.
 await mkdir(out);
 const files={};
 const manifestPath=runtimeRoot+'runtime-manifest.json',pdfRuntime=JSON.parse(await readFile(join(src,manifestPath),'utf8')),runtimeAssets=validateRuntimeManifest(pdfRuntime);
 if(pdfRuntime.lockHash!==digest(await readFile(join(src,'compiler/package-lock.json'))))throw Error('PDF runtime dependency lock mismatch.');
 for(const [name,info] of Object.entries(runtimeAssets)){const b=await readFile(join(src,runtimeRoot+name));if(b.length!==info.bytes||digest(b)!==info.sha256)throw Error('PDF runtime asset mismatch: '+name);}
 for(const path of [...releaseFiles,manifestPath,...Object.keys(runtimeAssets).map(n=>runtimeRoot+n)]){
  const input=join(src,path),target=join(out,path);
  if(!(await lstat(input)).isFile())throw Error('Non-regular release source: '+path);
  await mkdir(dirname(target),{recursive:true});await copyFile(input,target);
  files[path]=digest(await readFile(target));
 }
 // All eligible paths come from the already-verified static allowlist.
 const pagePolicy=headers.split('\n').find(l=>l.trim().startsWith('Content-Security-Policy:')).trim().slice('Content-Security-Policy: '.length);
 const offlineAssets={};
 for(const [path,sha256] of Object.entries(files)){
  if(path==='auth/callback/index.html'||path==='assets/callback.js'||path==='assets/account-bundle.js')continue;
  const served=path==='index.html'?'/':path.endsWith('/index.html')?'/'+path.slice(0,-'index.html'.length):'/'+path;
  const csp=path.endsWith('index.html')?pagePolicy:path===runtimeRoot+'worker.js'?workerCsp:null;
  offlineAssets[served]={sha256,...(csp?{csp}:{})};
 }
 const offlineIdentity=digest(JSON.stringify({sha,assets:offlineAssets}));
 const offlineTemplate=await readFile(join(src,'assets/v3/offline-worker-template.js'),'utf8');
 const offlineScript='self.__OFFICE_OFFLINE_RELEASE__='+JSON.stringify({identity:offlineIdentity,assets:offlineAssets})+';\n'+offlineTemplate;
 await writeFile(join(out,'offline-sw.js'),offlineScript,{flag:'wx'});files['offline-sw.js']=digest(offlineScript);
 await writeFile(join(out,'_headers'),headers,{flag:'wx'});files['_headers']=digest(headers);
 await writeFile(join(out,'release.json'),JSON.stringify({schemaVersion:1,sha,mode:'guest-only',accountActivation:false,files},null,2)+'\n',{flag:'wx'});
 return {out,files};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [, ,destination,sha]=process.argv;const r=await prepareRelease({destination,sha});console.log('PASS: prepared guest-only static artifact ('+Object.keys(r.files).length+' hashed files); no deployment.');
}

// Read-only release verification; deliberately no hosting credentials or mutation.
import {readFile,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=/^[a-f0-9]{64}$/;
export function releaseOrigin(value){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!(url.hostname==='office.thiepn.dev'||/^[a-z0-9-]+\.thiepn-office\.pages\.dev$/.test(url.hostname)))throw Error('Unapproved Office deployment origin.');
 return url.origin;
}
export function servedPath(path){
 if(typeof path!=='string'||!path||path.startsWith('/')||path.split('/').some(s=>!s||s==='.'||s==='..'||!/^[a-zA-Z0-9_.-]+$/.test(s)))throw Error('Invalid release path.');
 if(path==='index.html')return '/';
 if(path.endsWith('/index.html'))return '/'+path.slice(0,-'index.html'.length);
 return '/'+path;
}
export async function verifyLiveRelease({directory,origin,expectedSha,fetcher=fetch}){
 origin=releaseOrigin(origin);
 if(!/^[a-f0-9]{40}$/.test(expectedSha))throw Error('Exact release SHA required.');
 const local=resolve(directory),manifestBytes=await readFile(join(local,'release.json')),manifest=JSON.parse(manifestBytes);
 if(manifest.schemaVersion!==1||manifest.sha!==expectedSha||manifest.mode!=='guest-only'||manifest.accountActivation!==false||!manifest.files||typeof manifest.files!=='object'||Array.isArray(manifest.files)||!manifest.files['_headers']||!manifest.files['index.html'])throw Error('Invalid guest release manifest.');
 const entries=Object.entries(manifest.files);if(entries.length>20000)throw Error('Too many release files.');
 const expectedHeaders={};
 const rawHeaders=await readFile(join(local,'_headers'),'utf8');
 const defaultBlock=rawHeaders.split('\n\n')[0];
 const workerBlock=rawHeaders.split('\n\n').find(b=>b.startsWith('/assets/v3/pdf-runtime/worker.js\n'));
 const workerPolicy=workerBlock?.split('\n').find(l=>/^\s+Content-Security-Policy:/.test(l))?.split('Content-Security-Policy:')[1].trim();
 for(const line of defaultBlock.split('\n').slice(1)){
  const m=/^\s+([^:]+):\s*(.+)$/.exec(line);if(m)expectedHeaders[m[1].toLowerCase()]=m[2].trim();
 }
 for(const name of ['content-security-policy','x-content-type-options','referrer-policy','permissions-policy','cache-control'])if(!expectedHeaders[name])throw Error('Required release header missing: '+name);
 if(!expectedHeaders['content-security-policy'].includes("frame-ancestors 'none'")||expectedHeaders['content-security-policy'].includes("'unsafe-eval'"))throw Error('Unapproved script/frame security policy.');
 let verified=0;
 const remote=async(path,expected)=>{
  const response=await fetcher(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Live response failed: '+path+' '+response.status);
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(digest(bytes)!==expected)throw Error('Live asset hash mismatch: '+path);
  return response.headers;
 };
 await remote('/release.json',digest(manifestBytes));
 for(const [path,hash] of entries){
  if(path==='release.json'||!hex.test(hash))throw Error('Invalid release hash.');
  const served=servedPath(path),target=join(local,path);
  if(!(await lstat(target)).isFile()||digest(await readFile(target))!==hash)throw Error('Local artifact hash mismatch: '+path);
  if(path==='_headers')continue;
  const headers=await remote(served,hash);
  if(path==='index.html'||path.endsWith('/index.html')){
   for(const [name,value] of Object.entries(expectedHeaders)){
    if(headers.get(name)?.trim()!==value)throw Error('Live header mismatch: '+path+' '+name);
   }
  }
  if(path==='assets/v3/pdf-runtime/worker.js'&&(!workerPolicy||headers.get('content-security-policy')?.trim()!==workerPolicy||workerPolicy.includes("'unsafe-eval'")||!workerPolicy.includes("'wasm-unsafe-eval'")))throw Error('Live PDF worker CSP mismatch.');
  verified++;
 }
 return {sha:manifest.sha,origin,verified,mode:manifest.mode,accountActivation:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [, ,directory,origin,expectedSha]=process.argv;
 console.log(JSON.stringify(await verifyLiveRelease({directory,origin,expectedSha})));
}

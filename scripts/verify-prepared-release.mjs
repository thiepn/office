// Read-only validation of the actual CI-qualified artifact, with no hosting action.
import {readFile,lstat,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {releaseFiles,headers} from './prepare-release.mjs';
import {runtimeRoot,validateRuntimeManifest} from './pdf-runtime-contract.mjs';
import {servedPath} from './verify-live-release.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
export async function verifyPreparedRelease(directory,sha){
 if(!/^[a-f0-9]{40}$/.test(sha??''))throw Error('Exact qualified main SHA required.');
 const root=resolve(directory),manifest=JSON.parse(await readFile(join(root,'release.json'),'utf8'));
 if(manifest.schemaVersion!==1||manifest.sha!==sha||manifest.mode!=='guest-only'||manifest.accountActivation!==false||!manifest.files||Array.isArray(manifest.files))throw Error('Invalid prepared guest manifest.');
 const runtimePath=runtimeRoot+'runtime-manifest.json',runtime=JSON.parse(await readFile(join(root,runtimePath),'utf8')),runtimeFiles=validateRuntimeManifest(runtime);
 const paths=new Set([...releaseFiles,runtimePath,...Object.keys(runtimeFiles).map(p=>runtimeRoot+p),'offline-sw.js','_headers']);
 if(paths.size!==Object.keys(manifest.files).length)throw Error('Unexpected artifact inventory.');
 for(const path of paths){
  servedPath(path);const expected=manifest.files[path];
  if(!/^[a-f0-9]{64}$/.test(expected??''))throw Error('Missing artifact manifest hash: '+path);
  const target=join(root,path);if(!(await lstat(target)).isFile()||hash(await readFile(target))!==expected)throw Error('Qualified artifact hash mismatch: '+path);
 }
 for(const [name,info] of Object.entries(runtimeFiles)){
  const bytes=await readFile(join(root,runtimeRoot+name));if(bytes.length!==info.bytes||hash(bytes)!==info.sha256)throw Error('Compiler manifest mismatch: '+name);
 }
 if(await readFile(join(root,'_headers'),'utf8')!==headers)throw Error('Qualified artifact security policy mismatch.');
 const boot=await readFile(join(root,'assets/boot.js'),'utf8'),callback=await readFile(join(root,'assets/callback.js'),'utf8');
 if(!boot.includes('startOffice(null)')||/completeCallback\s*\(/.test(callback))throw Error('Guest-only boundary mismatch.');
 async function walk(dir,prefix=''){
  for(const name of await readdir(dir)){
   const relative=prefix+name,target=join(dir,name),stat=await lstat(target);
   if(stat.isDirectory()){if(![...paths].some(p=>p.startsWith(relative+'/')))throw Error('Unexpected artifact directory: '+relative);await walk(target,relative+'/');}
   else if(!stat.isFile()||relative!=='release.json'&&!paths.has(relative))throw Error('Unexpected artifact file: '+relative);
  }
 }
 await walk(root);
 return {sha,files:paths.size,accountActivation:false,mode:'guest-only'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [, ,directory,sha]=process.argv;console.log(JSON.stringify(await verifyPreparedRelease(directory,sha)));
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {headers} from '../scripts/prepare-release.mjs';
import {releaseOrigin,servedPath,verifyLiveRelease} from '../scripts/verify-live-release.mjs';
const sha='a'.repeat(40),hash=b=>createHash('sha256').update(b).digest('hex');
test('release verification accepts only exact Office deployment origins and canonical paths',()=>{
 assert.equal(releaseOrigin('https://office.thiepn.dev'),'https://office.thiepn.dev');
 assert.equal(releaseOrigin('https://1234abcd.thiepn-office.pages.dev'),'https://1234abcd.thiepn-office.pages.dev');
 for(const u of ['http://office.thiepn.dev','https://office.thiepn.dev.evil.test','https://user@office.thiepn.dev','https://office.thiepn.dev/docs/'])assert.throws(()=>releaseOrigin(u));
 assert.equal(servedPath('index.html'),'/');assert.equal(servedPath('docs/index.html'),'/docs/');
 for(const p of ['../test','assets/../file','//test','%2e%2e/file'])assert.throws(()=>servedPath(p));
});
test('read-only verifier checks manifest, local and live bytes, activation and security headers',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'office-release-test-'));
 try{
  await mkdir(join(dir,'docs'));const contents={'index.html':'home','docs/index.html':'docs','_headers':headers};
  for(const [name,value] of Object.entries(contents))await writeFile(join(dir,name),value);
  const manifest={schemaVersion:1,sha,mode:'guest-only',accountActivation:false,files:Object.fromEntries(Object.entries(contents).map(([k,v])=>[k,hash(v)]))};
  const json=JSON.stringify(manifest);await writeFile(join(dir,'release.json'),json);
  const httpHeaders=Object.fromEntries(headers.split('\n\n')[0].trim().split('\n').slice(1).map(l=>{const i=l.indexOf(':');return [l.slice(0,i).trim(),l.slice(i+1).trim()];}));
  const routes={'/release.json':json,'/':'home','/docs/':'docs'};
  const fetcher=async url=>new Response(routes[new URL(url).pathname],{headers:httpHeaders});
  const opts={directory:dir,origin:'https://office.thiepn.dev',expectedSha:sha,fetcher};
  assert.equal((await verifyLiveRelease(opts)).verified,2);
  await assert.rejects(verifyLiveRelease({...opts,fetcher:async url=>new Response(routes[new URL(url).pathname]+'changed',{headers:httpHeaders})}),/hash mismatch/);
  await assert.rejects(verifyLiveRelease({...opts,fetcher:async url=>new Response(routes[new URL(url).pathname])}),/header mismatch/);
  await assert.rejects(verifyLiveRelease({...opts,expectedSha:'b'.repeat(40)}),/manifest/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

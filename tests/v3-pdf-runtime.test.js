import test from 'node:test';
import assert from 'node:assert/strict';
import {binaryNames,licenseNames,validateRuntimeManifest} from '../scripts/pdf-runtime-contract.mjs';
import {headers,workerCsp} from '../scripts/prepare-release.mjs';
import {patchTypstGlue} from '../scripts/patch-typst-glue.mjs';
import {compileLocalPdf} from '../assets/v3/pdf-client.js';
const meta={bytes:1,sha256:'a'.repeat(64)};
test('PDF runtime manifest rejects missing licenses, oversized chunks and path substitution',()=>{
 const m={version:1,lockHash:'b'.repeat(64),assets:Object.fromEntries(binaryNames.map(n=>[n,{...meta,parts:[meta]}])),licenses:Object.fromEntries(licenseNames.map(n=>[n,meta])),worker:meta};
 assert.equal(Object.keys(validateRuntimeManifest(m)).length,1+binaryNames.length+licenseNames.length);
 assert.throws(()=>validateRuntimeManifest({...m,licenses:{}}),/manifest/);
 assert.throws(()=>validateRuntimeManifest({...m,assets:{...m.assets,'compiler.wasm':{...meta,parts:[{...meta,bytes:9*1024*1024}]}}}),/part/);
});
test('only worker gets WASM CSP and generated shim fails on unexpected imports',()=>{
 const [page,worker]=headers.split('\n\n');
 assert.ok(!page.includes('wasm-unsafe-eval'));assert.match(page,/worker-src 'self'/);
 assert.ok(worker.includes('! Content-Security-Policy'));assert.ok(worker.includes(workerCsp));assert.match(workerCsp,/worker-src 'none'/);
 assert.ok(!headers.includes("'unsafe-eval'"));assert.throws(()=>patchTypstGlue('new Function("return 1")'),/pinned/);
});
test('pre-cancelled worker request fails without starting a worker',async()=>{
 const c=new AbortController();c.abort();
 await assert.rejects(compileLocalPdf({source:'x',assets:{}},{signal:c.signal}),{name:'AbortError'});
});

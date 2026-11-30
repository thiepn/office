import test from 'node:test';
import assert from 'node:assert/strict';
import {create,revise} from '../assets/model.js';
import {PAGE_DEFAULTS} from '../assets/page-format.js';
import {validateSyncDocument} from '../assets/sync-contract.js';
import {packLegacyRecord,recoverLegacyRecord,canonicalJSON} from '../assets/v3/legacy-bridge.js';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
const p=text=>({type:'paragraph',content:[{type:'text',text}]});
const rich={version:2,originalMarkdown:'source',page:{...PAGE_DEFAULTS,header:'Header'},content:{type:'doc',content:[p('Mathematics 수학'),{type:'officeImage',attrs:{src:png,alt:'Figure',width:120}},p('End')]}};
function legacy(){
 const a=create('legacy-id','Title','source','2026-01-01T00:00:00Z');
 const b=revise(a,0,{rich,library:{folder:'University/Notes',starred:true}},'2026-01-02T00:00:00Z',true);
 return revise(b,1,{title:'Revised',trashed:true},'2026-01-03T00:00:00Z',true);
}
test('legacy bridge preserves plain, rich V1 and rich V2 records exactly',async()=>{
 const plain=create('plain','Text','old source','2026-01-01T00:00:00Z');
 const v1=create('v1','Old','old source','2026-01-01T00:00:00Z',{version:1,originalMarkdown:'old source',content:{type:'doc',content:[p('old')]}} );
 for(const record of [plain,v1,legacy()]){
  const original=canonicalJSON(record),bundle=await packLegacyRecord(record);
  assert.equal(canonicalJSON(record),original);
  assert.deepEqual(await recoverLegacyRecord(bundle),record);
  assert.throws(()=>validateSyncDocument(bundle.document,true));
 }
});
test('deduplicates across current document and historical snapshots',async()=>{
 const bundle=await packLegacyRecord(legacy());
 assert.equal(bundle.assets.length,1);assert.equal(bundle.document.assetRefs.length,1);
 assert.equal(bundle.revisions.length,2);
 assert.ok(!JSON.stringify(bundle.document).includes(png));
 assert.ok(!JSON.stringify(bundle.revisions).includes(png));
 assert.equal((await recoverLegacyRecord(bundle)).history[1].rich.content.content[1].attrs.src,png);
});
test('rejects missing, corrupted or extra assets and changed document identity',async()=>{
 const fresh=()=>packLegacyRecord(legacy());
 let b=await fresh();b.assets=[];await assert.rejects(recoverLegacyRecord(b),/Missing asset/);
 b=await fresh();b.assets[0].bytes[b.assets[0].bytes.length-1]^=1;await assert.rejects(recoverLegacyRecord(b),/integrity/);
 b=await fresh();b.assets.push(b.assets[0]);await assert.rejects(recoverLegacyRecord(b),/Duplicate/);
 b=await fresh();b.document.record.title='Changed';await assert.rejects(recoverLegacyRecord(b),/checksum/);
});

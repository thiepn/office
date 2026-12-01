import test from 'node:test';
import assert from 'node:assert/strict';
import {create,revise} from '../assets/model.js';
import {PAGE_DEFAULTS} from '../assets/page-format.js';
import {packNativeRecord,recoverNativeRecord} from '../assets/v3/native-document.js';
import {recordFingerprint} from '../assets/v3/legacy-bridge.js';
import {validateSyncDocument} from '../assets/sync-contract.js';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
const p=text=>({type:'paragraph',content:[{type:'text',text}]});
const rich={version:2,originalMarkdown:'original',page:{...PAGE_DEFAULTS,header:'Header'},content:{type:'doc',content:[p('수학'),{type:'officeImage',attrs:{src:png,alt:'Figure',width:120}}]}};
test('native document preserves validated legacy content and historical snapshots',async()=>{
 const original=create('id','Legacy','original','2026-01-01T00:00:00Z');
 const record=revise(original,0,{rich,library:{folder:'Course',starred:true}},'2026-01-02T00:00:00Z',true);
 const bundle=await packNativeRecord(record),d=bundle.document;
 assert.equal(d.encoding,'office-native-3');assert.equal(d.originalMarkdown,'original');assert.equal(d.content.content[1].attrs.assetId,bundle.assets[0].id);
 assert.deepEqual(await recoverNativeRecord(bundle),record);assert.throws(()=>validateSyncDocument(d,true));
 assert.deepEqual(await recoverNativeRecord(await packNativeRecord(original)),original);
});
test('native metadata and styles persist across compatibility editor saves',async()=>{
 const record=create('id','Legacy','original','2026-01-01T00:00:00Z');
 const first=await packNativeRecord(record);
 const previous={...first.document,metadata:{language:'ko',tags:['수학']}};
 const revised=revise(record,0,{title:'Second'},'2026-01-02T00:00:00Z',true);
 const next=await packNativeRecord(revised,previous);
 assert.deepEqual(next.document.metadata,previous.metadata);
 assert.deepEqual(await recoverNativeRecord(next),revised);
});
test('native record rejects changed content, malformed metadata and forged projection',async()=>{
 const fresh=()=>packNativeRecord(create('id','Title','body','2026-01-01T00:00:00Z'));
 let b=await fresh();b.document.title='Changed';await assert.rejects(recoverNativeRecord(b),/checksum/);
 b=await fresh();b.document.metadata.tags=[''];let {integrity,...payload}=b.document;b.document.integrity=await recordFingerprint(payload);await assert.rejects(recoverNativeRecord(b),/metadata/);
 b=await fresh();b.document.originalMarkdown='Changed';({integrity,...payload}=b.document);b.document.integrity=await recordFingerprint(payload);await assert.rejects(recoverNativeRecord(b),/checksum/);
});

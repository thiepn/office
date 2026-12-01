import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRich} from '../assets/rich-format.js';
import {create,revise} from '../assets/model.js';
import {validateSyncDocument} from '../assets/sync-contract.js';
import {PAGE_DEFAULTS} from '../assets/page-format.js';
import {defaultLinkedStyles,paragraphPreset} from '../assets/v3/paragraph-presets.js';
import {packNativeRecord,recoverNativeRecord} from '../assets/v3/native-document.js';
const v3=()=>({version:3,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',attrs:{officeStyles:defaultLinkedStyles()},content:[{type:'paragraph',attrs:{officeStyleId:'body'},content:[{type:'text',text:'Linked'}]}]}});
test('guest V3 linked styles survive native persistence without changing Account acceptance',async()=>{
 const r=v3();assert.equal(validateRich(r,true),r);assert.throws(()=>validateRich(r),/Unsupported/);
 const record=create('styles','Styles','', '2026-01-01T00:00:00Z',r,true);
 assert.throws(()=>validateSyncDocument(record),/Unsupported/);
 const bundle=await packNativeRecord(record);assert.equal(bundle.document.profile,'rich-v3');assert.deepEqual(bundle.document.styles,r.content.attrs.officeStyles);
 assert.deepEqual(await recoverNativeRecord(bundle),record);
 assert.throws(()=>revise(record,0,{rich:{version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph'}]}}},'2026-01-02T00:00:00Z',true),/downgraded/);
});
test('invalid linked identities and incompatible style definitions are rejected',()=>{
 const r=v3();r.content.content[0].attrs.officeStyleId='missing';assert.throws(()=>validateRich(r,true),/Unknown/);
 const s=v3();s.content.attrs.officeStyles.defaults.paragraph.font='libertinus-serif';assert.throws(()=>validateRich(s,true),/represented/);
 assert.equal(paragraphPreset('heading-2').typography.size,18);
});

test('guest character identity validates, persists, and does not change Account or V2 acceptance',async()=>{
 const r=v3(),text=r.content.content[0].content[0];text.marks=[{type:'italic'},{type:'officeCharacterStyle',attrs:{id:'emphasis'}}];
 assert.equal(validateRich(r,true),r);
 const record=create('characters','Characters','', '2026-01-01T00:00:00Z',r,true);
 assert.deepEqual(await recoverNativeRecord(await packNativeRecord(record)),record);
 assert.throws(()=>validateRich({...r,version:2},true));
 text.marks[1].attrs.id='body';assert.throws(()=>validateRich(r,true),/Unknown character style/);
});

test('guest V3 block style references survive native recovery and reject incompatible style IDs',async()=>{
 const r=v3();r.content.content.push({type:'table',attrs:{officeBlockStyleId:'table-grid'},content:[{type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph'}]}]}]},{type:'academicBlock',attrs:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',kind:'theorem',label:'stable',officeBlockStyleId:'theorem'},content:[{type:'paragraph'}]});
 assert.equal(validateRich(r,true),r);const record=create('blocks','Blocks','', '2026-01-01T00:00:00Z',r,true);assert.deepEqual(await recoverNativeRecord(await packNativeRecord(record)),record);
 r.content.content[1].attrs.officeBlockStyleId='theorem';assert.throws(()=>validateRich(r,true),/Unknown block style/);
});

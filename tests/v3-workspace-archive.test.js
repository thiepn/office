import test from 'node:test';
import assert from 'node:assert/strict';
import {create} from '../assets/model.js';
import {packNativeRecord} from '../assets/v3/native-document.js';
import {makeDraftRow} from '../assets/v3/drafts.js';
import {createWorkspaceArchive,parseWorkspaceArchive} from '../assets/v3/workspace-archive.js';
import {readWordPackage,zipStore} from '../assets/word-format.js';
const source=create('original','Title','수학','2026-01-01T00:00:00Z');
async function snapshot(){
 const b=await packNativeRecord(source,{metadata:{language:'ko',tags:['수학']}});
 const draft=await makeDraftRow('tab-1',{kind:'thiepn-office-unsaved-draft',documentId:'original',baseRevision:0,title:'Title',body:'Draft',rich:null,recoveryText:null,recordedAt:'2026-01-01T00:00:00Z'});
 return {documents:[source],v3Documents:[b.document],v3Revisions:[{id:'original',history:b.revisions}],v3Assets:b.assets,v3Drafts:[draft],v3MigrationJournal:[{id:'original',sourceRevision:0,state:'native-committed',originalProtected:true}]};
}
test('native ZIP roundtrips metadata, protected originals, journals and drafts',async()=>{
 const expected=await snapshot(),bytes=await createWorkspaceArchive(expected);
 assert.deepEqual(await parseWorkspaceArchive(bytes),expected);
 const zip=await readWordPackage(bytes);assert.ok(zip.names.includes('documents/original.json'));assert.ok(zip.names.includes('originals/original.json'));
});
test('native ZIP rejects tampering, unlisted files and unknown stores',async()=>{
 const original=await snapshot(),bytes=await createWorkspaceArchive(original),zip=await readWordPackage(bytes),files={};
 for(const n of zip.names)files[n]=await zip.get(n,true,true);
 files['documents/original.json']=new TextEncoder().encode('{}');
 await assert.rejects(parseWorkspaceArchive(zipStore(files)),/integrity/);
 files['documents/original.json']=await zip.get('documents/original.json',true,true);files['extra.json']='{}';
 await assert.rejects(parseWorkspaceArchive(zipStore(files)),/archive/);
 await assert.rejects(createWorkspaceArchive({...original,v3Projects:[]}),/profile/);
});

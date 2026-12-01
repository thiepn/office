import test from 'node:test';
import assert from 'node:assert/strict';
import {create,revise} from '../assets/model.js';
import {PAGE_DEFAULTS} from '../assets/page-format.js';
import {packNativeRecord} from '../assets/v3/native-document.js';
import {makeDraftRow} from '../assets/v3/drafts.js';
import {createWorkspaceArchive,parseWorkspaceArchive} from '../assets/v3/workspace-archive.js';
import {readWordPackage,zipStore} from '../assets/word-format.js';
const source=create('original','Title','수학','2026-01-01T00:00:00Z');
async function snapshot(){
 const b=await packNativeRecord(source,{metadata:{language:'ko',tags:['수학']}});
 const draft=await makeDraftRow('tab-1',{kind:'thiepn-office-unsaved-draft',documentId:'original',baseRevision:0,title:'Title',body:'Draft',rich:null,recoveryText:null,recordedAt:'2026-01-01T00:00:00Z'});
 return {documents:[source],v3Documents:[b.document],v3Revisions:[{id:'original',history:b.revisions}],v3Assets:b.assets,v3Drafts:[draft],v3Projects:[],v3Sources:[],v3MigrationJournal:[{id:'original',sourceRevision:0,state:'native-committed',originalProtected:true}]};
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
 await assert.rejects(createWorkspaceArchive({...original,v3Settings:[]}),/profile/);
});

test('archive stores exact binary assets separately and retains metadata and revision images',async()=>{
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
 const rich={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph'},{type:'officeImage',attrs:{src:png,alt:'Figure',width:120}}]}};
 const initial=create('image-doc','Image','', '2026-01-01T00:00:00Z',rich,true);
 const current=revise(initial,0,{title:'Revised image'},'2026-01-02T00:00:00Z',true);
 const b=await packNativeRecord(current,{metadata:{language:'de',tags:['Bild']}});
 const s={documents:[],v3Documents:[b.document],v3Revisions:[{id:current.id,history:b.revisions}],v3Assets:b.assets,v3Drafts:[],v3MigrationJournal:[],v3Projects:[],v3Sources:[]};
 const bytes=await createWorkspaceArchive(s),roundtrip=await parseWorkspaceArchive(bytes),zip=await readWordPackage(bytes);
 assert.deepEqual(roundtrip,s);assert.equal(b.assets.length,1);assert.equal(zip.names.filter(n=>n.endsWith('.bin')).length,1);
 assert.ok(!JSON.stringify(roundtrip.v3Documents).includes(png));assert.ok(!JSON.stringify(roundtrip.v3Revisions).includes(png));
 await assert.rejects(createWorkspaceArchive({...s,v3Assets:[]}),/Missing native image asset/);
});

test('legacy v1 native ZIP remains readable as the new empty project profile',async()=>{
 const original=await snapshot(),bytes=await createWorkspaceArchive(original),zip=await readWordPackage(bytes),files={};
 for(const n of zip.names)files[n]=await zip.get(n,true,true);
 const manifest=JSON.parse(new TextDecoder().decode(files['manifest.json']));manifest.version=1;manifest.profile='compatible-3';files['manifest.json']=JSON.stringify(manifest);
 assert.deepEqual(await parseWorkspaceArchive(zipStore(files)),original);
});

test('native ZIP preserves reusable source snapshots without modifying citations',async()=>{
 const original=await snapshot(),row={id:'library-source',source:{id:'11111111-1111-4111-8111-111111111111',key:'math',type:'book',fields:{title:'Mathematics'}},addedAt:'2026-01-01T00:00:00Z',origin:{documentId:'original',revision:0}};
 const full={...original,v3Sources:[row]};
 assert.deepEqual(await parseWorkspaceArchive(await createWorkspaceArchive(full)),full);
});

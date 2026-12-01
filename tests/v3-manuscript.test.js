import test from 'node:test';
import assert from 'node:assert/strict';
import {create,revise} from '../assets/model.js';
import {createManuscript,reviseManuscript} from '../assets/v3/manuscript-model.js';
import {exportManuscriptProject} from '../assets/v3/manuscript-export.js';
import {officeTypstFixture} from './fixtures/v3-office-typst-fixture.mjs';
import {typstProjectZip} from '../assets/v3/typst-export.js';
import {readWordPackage} from '../assets/word-format.js';
const now='2026-01-01T00:00:00Z';
test('manuscript combines ordered source snapshots with unique academic/citation identities and immutable provenance',async()=>{
 const a=create('chapter-a','A','',now,officeTypstFixture,true),b=create('chapter-b','B','',now,officeTypstFixture,true);
 const p=reviseManuscript(createManuscript('project-1','Research manuscript',now),{chapterIds:[a.id,b.id]},now);
 const before=JSON.stringify([a,b]),project=await exportManuscriptProject({project:p,records:[a,b]});
 assert.equal(JSON.stringify([a,b]),before);assert.equal(project.manifest.chapters.length,2);
 assert.equal(project.manifest.chapters[0].documentId,a.id);assert.equal(project.manifest.chapters[1].documentId,b.id);
 const labels=[...project.source.matchAll(/<office-([0-9a-f-]+)>/g)].map(m=>m[1]);assert.equal(new Set(labels).size,2);
 assert.match(project.source,/Theorem 1/);assert.match(project.source,/Theorem 2/);
 assert.equal(Object.keys(project.assets).length,2);
 const zip=await readWordPackage(typstProjectZip(project));assert.deepEqual(JSON.parse(await zip.get('manuscript.json')),project.manifest);
 await assert.rejects(exportManuscriptProject({project:p,records:[b,a]}),/unavailable/);
});

test('guest manuscript cross-chapter references use chapter identity even with identical copied target IDs',async()=>{
 const {validateRich}=await import('../assets/rich-format.js'),{exportTypstProject}=await import('../assets/v3/typst-export.js');
 const source=structuredClone(officeTypstFixture),target=source.content.content.find(n=>n.type==='academicBlock').attrs.id;
 source.version=3;source.content.content.unshift({type:'paragraph',content:[{type:'text',text:'Cross chapter target '},{type:'academicReference',attrs:{targetId:target,targetDocumentId:'chapter-b'}}]});
 const a=create('chapter-a','A','',now,source,true),b=create('chapter-b','B','',now,officeTypstFixture,true);
 assert.throws(()=>validateRich({...source,version:2},true),/reference target/);
 const legacy={version:1,originalMarkdown:'',content:{type:'doc',content:[source.content.content[0]]}};assert.throws(()=>validateRich(legacy),/reference target/);
 assert.throws(()=>exportTypstProject(source),/require manuscript publication/);
 const p=reviseManuscript(createManuscript('project-1','Research manuscript',now),{chapterIds:[a.id,b.id]},now),before=JSON.stringify([a,b]);
 const result=await exportManuscriptProject({project:p,records:[a,b]});
 assert.match(result.source,/#text\("Cross chapter target "\)#link\(<office-[0-9a-f-]+>\)\[#text\("Theorem 2"\)\]/);
 const reorder=reviseManuscript(p,{chapterIds:[b.id,a.id]},now),reordered=await exportManuscriptProject({project:reorder,records:[b,a]});
 assert.match(reordered.source,/#text\("Cross chapter target "\)#link\(<office-[0-9a-f-]+>\)\[#text\("Theorem 1"\)\]/);
 assert.equal(JSON.stringify([a,b]),before);
 const removed=reviseManuscript(p,{chapterIds:[a.id]},now);await assert.rejects(exportManuscriptProject({project:removed,records:[a]}),/Unresolved manuscript reference/);
});

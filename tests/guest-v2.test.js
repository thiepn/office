import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRich} from '../assets/rich-format.js';
import {create,revise,selectDocuments} from '../assets/model.js';
import {validateSyncDocument,operation} from '../assets/sync-contract.js';
import {createGuestBackup,parseGuestBackup} from '../assets/guest-backup.js';
import {exportWord,readWordPackage} from '../assets/word-format.js';
import {PAGE_DEFAULTS,validImage,imageBytes} from '../assets/page-format.js';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
const rich={version:2,originalMarkdown:'original',page:{...PAGE_DEFAULTS,header:'Header',footer:'Footer',pageNumbers:true},content:{type:'doc',content:[{type:'heading',attrs:{level:4},content:[{type:'text',text:'Chapter'}]},{type:'paragraph',attrs:{officeIndent:24,officeFirstLine:-12},content:[{type:'text',text:'x',marks:[{type:'typography',attrs:{font:'times',size:11,color:'#123456'}},{type:'highlight',attrs:{color:'#fff2a6'}},{type:'superscript'}]}]},{type:'officeImage',attrs:{src:png,alt:'Figure',width:120}},{type:'officePageBreak'},{type:'paragraph',content:[{type:'text',text:'Second page'}]}]}};
test('guest rich V2 permits validated enhancements but V1/account contract fails closed',()=>{
 assert.equal(validateRich(rich,true),rich);assert.throws(()=>validateRich(rich),/Unsupported/);assert.throws(()=>validateRich(rich,1),/Unsupported/);
 const old=create('id','Legacy','original','2026-01-01T00:00:00Z');const next=revise(old,0,{rich,library:{folder:'University/Notes',starred:true}},'2026-01-02T00:00:00Z',true);
 assert.equal(next.id,old.id);assert.equal(next.history[0].body,'original');assert.deepEqual(validateSyncDocument(next,true),next);assert.throws(()=>validateSyncDocument(next));assert.throws(()=>operation('11111111-1111-4111-8111-111111111111',0,next));assert.equal(selectDocuments([next],{folder:'University/Notes',starred:true}).length,1);
 const downgraded={version:1,originalMarkdown:'original',content:{type:'doc',content:[{type:'paragraph'}]}};assert.throws(()=>revise(next,1,{rich:downgraded},undefined,true),/downgraded/);
});
test('guest V2 backup retains rich content, IDs, revision history and organization',async()=>{
 const old=create('id','Legacy','original','2026-01-01T00:00:00Z');
 const next=revise(old,0,{rich,library:{folder:'Notes',starred:true}},'2026-01-02T00:00:00Z',true);
 assert.deepEqual(await parseGuestBackup(JSON.stringify(await createGuestBackup([next]))),[next]);
});
test('raster policy rejects external and SVG images; native Word emits image, break and page field parts',async()=>{
 assert.equal(validImage(rich.content.content[2].attrs),true);assert.equal(imageBytes(png).w,1);
 assert.equal(validImage({...rich.content.content[2].attrs,src:'https://example.test/x.png'}),false);assert.equal(validImage({...rich.content.content[2].attrs,src:'data:image/svg+xml;base64,AAAA'}),false);
 const zip=await readWordPackage(exportWord(rich));
 assert.ok(zip.names.includes('word/media/image1.png'));assert.ok(zip.names.includes('word/header1.xml'));assert.ok(zip.names.includes('word/footer1.xml'));
 const doc=await zip.get('word/document.xml');assert.match(doc,/<w:br w:type="page"/);assert.match(doc,/<w:headerReference/);assert.match(doc,/<w:footerReference/);assert.match(doc,/<w:vertAlign w:val="superscript"/);assert.match(doc,/w:fill="FFF2A6"/);assert.match(await zip.get('word/footer1.xml'),/w:instr=" PAGE "/);
});

test('native Word serializes horizontal and vertical table merges without duplicating cell content',async()=>{
 const p=t=>({type:'paragraph',content:[{type:'text',text:t}]}),cell=(t,w=1,h=1)=>({type:'tableCell',attrs:{colspan:w,rowspan:h,colwidth:null},content:[p(t)]});
 const table={type:'table',content:[{type:'tableRow',content:[cell('Merged horizontally',2),cell('Merged vertically',1,2)]},{type:'tableRow',content:[cell('Left'),cell('Right')]}]};
 const r={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[table]}};
 const z=await readWordPackage(exportWord(r)),xml=await z.get('word/document.xml');
 assert.match(xml,/<w:gridSpan w:val="2"\/>/);assert.match(xml,/<w:vMerge w:val="restart"\/>/);assert.match(xml,/<w:vMerge\/>/);assert.equal(xml.match(/Merged vertically/g).length,1);
});

test('guest footnotes retain identity in native format and generate native Word parts',async()=>{
 const id='11111111-1111-4111-8111-111111111111',n={type:'officeFootnote',attrs:{id,text:'A source & explanation.'}};
 const r={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Statement'},n]}]}};
 assert.equal(validateRich(r,true),r);assert.throws(()=>validateRich(r));assert.throws(()=>validateRich({...r,content:{type:'doc',content:[{type:'paragraph',content:[n,n]}]}},true),/duplicate footnote/);
 const zip=await readWordPackage(exportWord(r));assert.match(await zip.get('word/document.xml'),/w:footnoteReference w:id="1"/);assert.match(await zip.get('word/footnotes.xml'),/A source &amp; explanation\./);
});

test('guest sections are strictly validated, excluded from V1 and exported as Word section properties',async()=>{
 const a={layout:{paper:'Letter',orientation:'landscape',margin:25},page:{...PAGE_DEFAULTS,header:'Section B'}};
 const r={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph'},{type:'officeSectionBreak',attrs:a},{type:'paragraph'}]}};
 assert.equal(validateRich(r,true),r);assert.throws(()=>validateRich(r));assert.throws(()=>validateRich({...r,content:{type:'doc',content:[{type:'officeSectionBreak',attrs:{...a,layout:{...a.layout,margin:999}}}]}},true),/Invalid page layout/);
 const z=await readWordPackage(exportWord(r));const xml=await z.get('word/document.xml');assert.equal((xml.match(/<w:sectPr>/g)||[]).length,2);assert.match(xml,/<w:type w:val="nextPage"\/>/);assert.match(xml,/w:orient="landscape"/);assert.match(await z.get('word/header2.xml'),/Section B/);
});

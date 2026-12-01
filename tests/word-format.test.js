import test from 'node:test';
import assert from 'node:assert/strict';
import {zipStore,readWordPackage,crc32,exportWord} from '../assets/word-format.js';
const rich={version:1,originalMarkdown:'',content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Grüße 한국어 < & >',marks:[{type:'bold'}]}]}]},layout:{paper:'A4',orientation:'portrait',margin:20}};
test('native OOXML archive preserves Unicode and XML escaping',async()=>{
 const bytes=exportWord(rich);assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);
 const zip=await readWordPackage(bytes);assert.ok(zip.names.includes('[Content_Types].xml'));const doc=await zip.get('word/document.xml');assert.match(doc,/Grüße 한국어 &lt; &amp; &gt;/);assert.match(doc,/<w:b\/>/);assert.match(doc,/<w:pgSz w:w="11906" w:h="16838"/);
 assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
});
test('DOCX rejects unsupported academic nodes instead of flattening',()=>{
 assert.throws(()=>exportWord({...rich,content:{type:'doc',content:[{type:'horizontalRule'}]}}),/Unsupported block/);
});
test('ZIP reader rejects unsafe paths, corrupted data and truncated archives',async()=>{
 await assert.rejects(readWordPackage(zipStore({'../unsafe':'bad'})),/Unsafe ZIP/);
 const b=zipStore({'word/document.xml':'test'});b[30+'word/document.xml'.length]^=1;const z=await readWordPackage(b);await assert.rejects(z.get('word/document.xml'),/checksum/);
 await assert.rejects(readWordPackage(b.slice(0,10)),/ZIP/);
});

test('linked table style exports a real bounded OOXML table style rather than rejecting the document',async()=>{
 const {defaultLinkedStyles}=await import('../assets/v3/paragraph-presets.js'),{PAGE_DEFAULTS}=await import('../assets/page-format.js');const registry=defaultLinkedStyles(),style=registry.styles.find(s=>s.id==='table-grid');style.properties={...style.properties,background:'#f0d9b5',borderColor:'#6e5430',borderWidthPt:1,cellPaddingPt:6};
 const r={...rich,version:3,page:{...PAGE_DEFAULTS},content:{type:'doc',attrs:{officeStyles:registry},content:[{type:'table',attrs:{officeBlockStyleId:'table-grid'},content:[{type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text:'Cell'}]}]}]}]}]}};
 const zip=await readWordPackage(exportWord(r)),doc=await zip.get('word/document.xml'),styles=await zip.get('word/styles.xml');assert.match(doc,/<w:tblStyle w:val="OfficeTable-table-grid"\/>/);assert.match(styles,/<w:style w:type="table" w:customStyle="1" w:styleId="OfficeTable-table-grid">/);assert.match(styles,/w:fill="F0D9B5"/);assert.match(styles,/w:sz="8" w:color="6E5430"/);assert.match(styles,/w:w="120" w:type="dxa"/);
});

test('linked paragraph and character identities are written as actual OOXML named styles',async()=>{
 const {defaultLinkedStyles,paragraphPreset}=await import('../assets/v3/paragraph-presets.js'),{PAGE_DEFAULTS}=await import('../assets/page-format.js');const registry=defaultLinkedStyles(),preset=paragraphPreset('heading-1',registry);
 const r={...rich,version:3,page:{...PAGE_DEFAULTS},content:{type:'doc',attrs:{officeStyles:registry},content:[{type:'heading',attrs:{level:1,officeStyleId:'heading-1',...preset.attrs},content:[{type:'text',text:'Linked heading',marks:[{type:'typography',attrs:preset.typography},{type:'officeCharacterStyle',attrs:{id:'emphasis'}}]}]}]}};
 const zip=await readWordPackage(exportWord(r)),doc=await zip.get('word/document.xml'),styles=await zip.get('word/styles.xml');
 assert.match(doc,/<w:pStyle w:val="OfficeParagraph-heading-1"\/>/);assert.match(doc,/<w:rStyle w:val="OfficeCharacter-emphasis"\/>/);assert.match(doc,/<w:b w:val="0"\/>/);assert.match(doc,/<w:i w:val="0"\/>/);assert.match(styles,/<w:outlineLvl w:val="0"\/>/);assert.match(styles,/<w:style w:type="character" w:customStyle="1" w:styleId="OfficeCharacter-emphasis">/);
});

test('native Word notes encode tabs and multiline text without flattening or stripping whitespace',async()=>{
 const {PAGE_DEFAULTS}=await import('../assets/page-format.js');const note='  First line\n\tSecond line\n\nLast line  ';
 const r={...rich,version:2,page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Reference'},{type:'officeFootnote',attrs:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',text:note}}]}]}};
 const zip=await readWordPackage(exportWord(r)),notes=await zip.get('word/footnotes.xml');assert.match(notes,/<w:footnoteRef\/><w:t xml:space="preserve"> <\/w:t><\/w:r>/);assert.match(notes,/<w:t xml:space="preserve">  First line<\/w:t><w:br\/><w:tab\/><w:t xml:space="preserve">Second line<\/w:t><w:br\/><w:br\/><w:t xml:space="preserve">Last line  <\/w:t>/);
});

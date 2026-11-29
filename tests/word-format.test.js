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

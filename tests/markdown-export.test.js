import test from 'node:test';
import assert from 'node:assert/strict';
import {exportMarkdown} from '../assets/markdown-export.js';
import {PAGE_DEFAULTS} from '../assets/page-format.js';
const r={version:2,originalMarkdown:'old content',page:{...PAGE_DEFAULTS,header:'Header'},content:{type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'Current heading'}]},{type:'paragraph',content:[{type:'text',text:'Edited text',marks:[{type:'bold'}]},{type:'officeFootnote',attrs:{id:'11111111-1111-4111-8111-111111111111',text:'Note text'}}]}]}};
test('Markdown export uses current content, emits notes and discloses formatting loss',()=>{const v=exportMarkdown(r);assert.match(v.markdown,/## Current heading/);assert.match(v.markdown,/\*\*Edited text\*\*\[\^1\]/);assert.match(v.markdown,/\[\^1\]: Note text/);assert.doesNotMatch(v.markdown,/old content/);assert.ok(v.warnings.some(x=>x.includes('headers')));});
test('unsupported Markdown content is rejected instead of dropped',()=>{const changed={...r,content:{type:'doc',content:[{type:'officeImage',attrs:{src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=',alt:'Figure',width:120}}]}};assert.throws(()=>exportMarkdown(changed),/cannot preserve officeImage/);});

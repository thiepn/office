import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectGuestDocument,locateNodePath} from '../assets/v3/document-doctor.js';
import {PAGE_DEFAULTS} from '../assets/page-format.js';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
const p=(...content)=>({type:'paragraph',content});
const t=text=>({type:'text',text});
const rich={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[
 {type:'heading',attrs:{level:3},content:[t('Heading')]},
 p(t('Reference '),{type:'academicReference',attrs:{targetId:a}},t(' citation '),{type:'researchCitation',attrs:{sourceId:b}}),
 {type:'officeImage',attrs:{src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=',alt:'',width:120}},
 {type:'researchCatalog',attrs:{sources:[{id:a,key:'a',type:'article',fields:{title:'A',doi:'10.1234/abc'}},{id:c,key:'c',type:'article',fields:{title:'C',doi:'https://doi.org/10.1234/ABC'}}]}}
]}};
test('doctor finds seeded defects without mutating content',()=>{
 const before=JSON.stringify(rich),report=inspectGuestDocument(rich);
 assert.equal(JSON.stringify(rich),before);
 assert.equal(report.errors,2);assert.equal(report.warnings,3);assert.equal(report.information,2);
 assert.deepEqual(report.issues.find(i=>i.code==='missing-reference').path,[1,1]);
 assert.ok(report.issues.some(i=>i.code==='duplicate-doi'));
});
test('clean document passes and malformed content fails closed',()=>{
 assert.deepEqual(inspectGuestDocument({...rich,content:{type:'doc',content:[p(t('Clean'))]}}),{issues:[],errors:0,warnings:0,information:0});
 assert.equal(inspectGuestDocument({...rich,version:99}).issues[0].code,'invalid-document');
});
test('navigation resolves nested child positions and rejects invalid paths',()=>{
 const child=(size,children=[])=>({nodeSize:size,childCount:children.length,child:i=>children[i]});
 const atom=child(1),root=child(10,[child(3),child(5,[child(2),atom])]);
 assert.equal(locateNodePath(root,[1,1]).node,atom);assert.equal(locateNodePath(root,[1,1]).pos,6);
 assert.equal(locateNodePath(root,[2]),null);
});

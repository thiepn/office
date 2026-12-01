import test from 'node:test';
import assert from 'node:assert/strict';
import {planMeasuredPages,planEditorParagraph,planEditorTable} from '../assets/v3/page-plan.js';
const section=(id,height=100)=>({id,geometry:{width:80,height,top:10,bottom:10,left:10,right:10}});
const block=(id,heights,sectionId='a',extra={})=>({id,sectionId,units:heights.map(height=>({height})),...extra});
test('measured fragments preserve order and reserve page footnotes',()=>{
 const b=block('p',[30,30,30]);b.units[1].notes=[{id:'note',height:25}];
 const plan=planMeasuredPages({sections:[section('a')],blocks:[b]});
 assert.deepEqual(plan.pages.flatMap(p=>p.fragments.map(f=>[f.from,f.to])),[[0,1],[1,2],[2,3]]);
 assert.equal(plan.pages[1].footnotes[0].id,'note');assert.equal(plan.diagnostics.length,0);
});
test('repeated table headers consume capacity without duplicating body fragments',()=>{
 const plan=planMeasuredPages({sections:[section('a')],blocks:[block('table',[40,40,40], 'a',{repeatHeaderHeight:20})]});
 assert.deepEqual(plan.pages.map(p=>p.fragments.map(f=>[f.from,f.to,f.repeatHeaderHeight])),[[[0,2,0]],[[2,3,20]]]);
});
test('explicit blank pages, section geometry and oversize diagnostics',()=>{
 const plan=planMeasuredPages({sections:[section('a'),section('b',200)],blocks:[block('one',[10]),{id:'break1',sectionId:'a',kind:'break'},{id:'break2',sectionId:'a',kind:'break'},block('two',[100],'a'),block('three',[100],'b')]});
 assert.equal(plan.pages.length,4);assert.equal(plan.pages[1].fragments.length,0);assert.equal(plan.pages[3].geometry.height,200);
 assert.equal(plan.diagnostics[0].code,'oversized-fragment');
});
test('atomic objects move intact; invalid geometry and limits fail closed',()=>{
 const plan=planMeasuredPages({sections:[section('a')],blocks:[block('one',[60]),block('two',[20,20],'a',{atomic:true})]});
 assert.deepEqual(plan.pages.map(p=>p.fragments.map(f=>f.blockId)),[['one'],['two']]);
 assert.throws(()=>planMeasuredPages({sections:[section('a',10)],blocks:[]}),/geometry/);
 assert.throws(()=>planMeasuredPages({sections:[section('a')],blocks:[block('one',[80,80])],maxPages:1}),/limit/);
});

test('editor paragraph adapter accounts for occupied page and prevents single-line starts and ends',()=>{
 const lines=Array.from({length:5},(_,i)=>({at:i+1,h:20}));
 const plan=planEditorParagraph(lines,70,100,0,10);
 assert.deepEqual(plan.pages.map(p=>p.fragments.map(f=>[f.from,f.to])),[[],[[0,5]]]);
 const plan2=planEditorParagraph(Array.from({length:6},(_,i)=>({at:i+1,h:20})),0,100,0,10);
 assert.deepEqual(plan2.pages.map(p=>p.fragments.map(f=>[f.from,f.to])),[[[0,4]],[[4,6]]]);
});

test('editor table planner keeps initial header/body together and accounts for repeated headers',()=>{
 const groups=[{h:20},{h:35},{h:35},{h:35}];const plan=planEditorTable(groups,20,1,55,100,0,10);
 assert.deepEqual(plan.pages.map(p=>p.fragments.map(f=>[f.from,f.to,f.repeatHeaderHeight])),[[],[[0,3,0]],[[3,4,15000]]]);
 const tall=planEditorTable([{h:40},{h:90},{h:20}],40,1,0,100,0,10);
 assert.deepEqual(tall.pages[0].fragments.map(f=>[f.from,f.to]),[[0,2]]);assert.equal(tall.diagnostics[0].code,'oversized-fragment');
});

test('linked style keep-together and custom widow/orphan rules affect measured editor fragments',()=>{
 const lines=Array.from({length:4},()=>({h:20}));
 const whole=planEditorParagraph(lines,40,100,0,10,{keepTogether:true});
 assert.deepEqual(whole.pages.map(p=>p.fragments.map(f=>[f.from,f.to])),[[],[[0,4]]]);
 const custom=planEditorParagraph(Array.from({length:8},()=>({h:20})),0,100,0,10,{widowLines:4,orphanLines:3});
 assert.deepEqual(custom.pages.map(p=>p.fragments.map(f=>[f.from,f.to])),[[[0,4]],[[4,8]]]);
});

test('editor paragraph adapter reserves notes on reference lines and retains order',()=>{
 const lines=[{h:20},{h:20,notes:[{id:'one',height:35}]},{h:20},{h:20,notes:[{id:'two',height:25}]},{h:20}];
 const plan=planEditorParagraph(lines,30,100,0,10,{widowLines:1,orphanLines:1});
 assert.deepEqual(plan.pages.flatMap(p=>p.footnotes.map(n=>n.id)),['one','two']);
 assert.ok(plan.pages.every(p=>p.bodyHeight+p.noteHeight<=100*750));
 for(const page of plan.pages)for(const note of page.footnotes)assert.ok(page.fragments.some(f=>lines.slice(f.from,f.to).some(l=>(l.notes??[]).some(n=>n.id===note.id))));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {translateTypstMath,typstString} from '../assets/v3/typst-math.js';
import {exportTypstProject,typstProjectZip} from '../assets/v3/typst-export.js';
import {readWordPackage} from '../assets/word-format.js';
import {officeTypstFixture,officeTypstProject} from './fixtures/v3-office-typst-fixture.mjs';
test('restricted mathematics translates common scripts, fractions and integrals',()=>{
 assert.equal(translateTypstMath(String.raw`\int_0^1 x \mathrm{d}x = \frac{1}{2}`),'integral_(0)^(1) x upright(d) x = frac(1, 2)');
 assert.equal(translateTypstMath(String.raw`\sqrt{x^2+y^2}`),'sqrt(x^(2) + y^(2))');
 for(const bad of ['#import "x"','a$','#eval','\\unknown{x}','\\begin{array}a\\end{array}','a^^2','{'])assert.throws(()=>translateTypstMath(bad));
});
test('source project quotes literal user text and retains images, references, notes and section geometry',async()=>{
 const p=officeTypstProject();
 assert.match(p.source,/OfficeV3Latin/);assert.match(p.source,/#footnote\[/);assert.match(p.source,/paper: "us-letter", flipped: true/);assert.match(p.source,/#link\(<office-/);assert.match(p.source,/#text\("OfficeV3Latin:.*Literal #import \\"never.typ\\"."/);
 assert.equal(Object.keys(p.assets).length,1);
 const zip=await readWordPackage(typstProjectZip(p));assert.equal(await zip.get('main.typ'),p.source);assert.deepEqual(await zip.get('assets/image-1.png',true,true),p.assets['assets/image-1.png']);
});
test('missing reference rejects the publication instead of emitting misleading numbering',()=>{
 const r=JSON.parse(JSON.stringify(officeTypstFixture));r.content.content.find(n=>n.type==='academicBlock').attrs.id='44444444-4444-4444-8444-444444444444';
 assert.throws(()=>exportTypstProject(r),/Unresolved/);
});

test('corrupt legacy PNG is reported without modifying the stored document',()=>{
 const r=JSON.parse(JSON.stringify(officeTypstFixture));const image=r.content.content.find(n=>n.type==='officeImage');
 image.attrs.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
 const before=JSON.stringify(r);assert.throws(()=>exportTypstProject(r),/Corrupt PNG image/);assert.equal(JSON.stringify(r),before);
});

test('indexed roots, binomials and single-token TeX arguments are translated without changing grouping',()=>{
 assert.equal(translateTypstMath('\\frac12'),'frac(1, 2)');
 assert.equal(translateTypstMath('x^12'),'x^(1) 2');
 assert.equal(translateTypstMath('\\sqrt[3]{x^2}'),'root(3, x^(2))');
 assert.equal(translateTypstMath('\\binom{n}{k}'),'binom(n, k)');
 assert.equal(translateTypstMath('\\frac{a,b}{c:d}'),'frac(a \\, b, c \\: d)');
});
test('matrix and cases syntax is structured, bounded, and rejects malformed environments',()=>{
 assert.equal(translateTypstMath('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}'),'mat(delim: "(", a, b; c, d;)');
 assert.equal(translateTypstMath('\\begin{bmatrix}\\frac12&x^2\\end{bmatrix}'),'mat(delim: "[", frac(1, 2), x^(2);)');
 assert.equal(translateTypstMath('\\begin{cases}x&\\text{if }x>0\\\\0&\\text{otherwise}\\end{cases}'),'cases(x & text("if ") x > 0, 0 & text("otherwise"))');
 for(const bad of ['a&b','\\begin{pmatrix}1&2\\\\3\\end{pmatrix}','\\begin{pmatrix}1\\end{bmatrix}','\\begin{cases}1\\end{cases}','\\begin{matrix}&1\\end{matrix}','\\begin{matrix}1&2\\\\\\end{matrix}','\\begin{matrix}#eval("x")\\end{matrix}'])assert.throws(()=>translateTypstMath(bad));
});

test('print-ready document suppresses publication front matter and explicitly resets section headers',()=>{
 const r=JSON.parse(JSON.stringify(officeTypstFixture));const section=r.content.content.find(n=>n.type==='officeSectionBreak');
 section.attrs.page.header='';section.attrs.page.footer='';
 const p=exportTypstProject(r,{title:'Metadata-only title',printDocument:true});
 assert.match(p.source,/#set document\(title: "Metadata-only title"\)/);
 assert.doesNotMatch(p.source,/#align\(center\)\[#text\(size: 22pt/);
 assert.match(p.source,/#set heading\(numbering: none\)/);
 assert.match(p.source,/paper: "us-letter", flipped: true[^\n]+header: none, footer: auto/);
 assert.match(p.source,/#footnote\[/);
});

test('numbered custom footer defers page counter evaluation to actual page context',()=>{
 const r=structuredClone(officeTypstFixture);r.page.footer='Contextual footer';r.page.pageNumbers=true;
 const section=r.content.content.find(n=>n.type==='officeSectionBreak');section.attrs.page.footer='';section.attrs.page.pageNumbers=false;
 const p=exportTypstProject(r);
 assert.match(p.source,/footer: context \[#grid\(columns: \(1fr, auto\), \[#text\("Contextual footer"\)\], \[#counter\(page\)\.display\("1"\)\]\)\]/);
 assert.match(p.source,/paper: "us-letter", flipped: true[^\n]+numbering: none[^\n]+footer: auto/);
});

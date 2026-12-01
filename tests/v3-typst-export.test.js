import test from 'node:test';
import assert from 'node:assert/strict';
import {translateTypstMath,typstString} from '../assets/v3/typst-math.js';
import {exportTypstProject,typstProjectZip} from '../assets/v3/typst-export.js';
import {readWordPackage} from '../assets/word-format.js';
import {officeTypstFixture,officeTypstProject} from './fixtures/v3-office-typst-fixture.mjs';
test('restricted mathematics translates common scripts, fractions and integrals',()=>{
 assert.equal(translateTypstMath(String.raw`\int_0^1 x \mathrm{d}x = \frac{1}{2}`),'integral_(0)^(1) x upright(d) x = frac(1, 2)');
 assert.equal(translateTypstMath(String.raw`\sqrt{x^2+y^2}`),'sqrt(x^(2) + y^(2))');
 for(const bad of ['#import "x"','a$','#eval','\\unknown{x}','\\begin{matrix}a\\end{matrix}','a^^2','{'])assert.throws(()=>translateTypstMath(bad));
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

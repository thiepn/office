import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultStyleRegistry,compileStyleRegistry} from '../assets/v3/styles.js';
test('semantic styles resolve document defaults, inheritance and local overrides',()=>{
 const r=defaultStyleRegistry();
 r.styles.find(x=>x.id==='body').properties.color='#123456';
 const styles=compileStyleRegistry(r);
 const h=styles.resolve('paragraph','heading-2',{sizePt:20});
 assert.equal(h.color,'#123456');assert.equal(h.sizePt,20);assert.equal(h.keepWithNext,true);assert.equal(h.lineHeight,1.35);
 assert.equal(styles.resolve('paragraph','heading-2').sizePt,18);
 assert.throws(()=>styles.resolve('character','heading-2'));
});
test('styles reject cycles, missing parents, unsupported CSS and invalid ranges',()=>{
 const a=defaultStyleRegistry();a.styles[0].basedOn='heading-1';assert.throws(()=>compileStyleRegistry(a),/Cyclic/);
 const b=defaultStyleRegistry();b.styles[1].basedOn='missing';assert.throws(()=>compileStyleRegistry(b),/Incompatible/);
 const c=defaultStyleRegistry();c.styles[0].properties.color='url(https://example.test)';assert.throws(()=>compileStyleRegistry(c),/property/);
 const d=defaultStyleRegistry();d.styles[0].properties.sizePt=999;assert.throws(()=>compileStyleRegistry(d),/property/);
});

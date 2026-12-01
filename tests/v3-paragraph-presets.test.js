import test from 'node:test';
import assert from 'node:assert/strict';
import {paragraphPreset,paragraphPresets} from '../assets/v3/paragraph-presets.js';
test('all paragraph presets map to validated compatible format',()=>{
 assert.equal(paragraphPresets.length,7);
 for(const p of paragraphPresets)assert.ok(paragraphPreset(p.id).typography.font);
 assert.equal(paragraphPreset('heading-2').level,2);
 assert.equal(paragraphPreset('heading-2').typography.size,18);
 assert.equal(paragraphPreset('body').level,null);
 assert.throws(()=>paragraphPreset('unknown'),/Unknown/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {create,revise} from '../assets/model.js';
import {createGuestBackup,parseGuestBackup} from '../assets/guest-backup.js';
test('guest backup preserves complete IDs, history and trash; rejects tampering and duplicate IDs',async()=>{
 const d=create('legacy-doc','Notes','original','2026-01-01T00:00:00Z');
 const saved=revise(d,0,{body:'new',trashed:true},'2026-01-02T00:00:00Z');
 const backup=await createGuestBackup([saved]);assert.deepEqual(await parseGuestBackup(JSON.stringify(backup)),[saved]);
 const damaged=structuredClone(backup);damaged.records[0].title='tampered';await assert.rejects(parseGuestBackup(JSON.stringify(damaged)),/checksum/);
 await assert.rejects(createGuestBackup([saved,saved]),/Duplicate/);
});

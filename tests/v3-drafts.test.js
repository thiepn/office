import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDraftRow,verifyDraftRow} from '../assets/v3/drafts.js';
const draft={kind:'thiepn-office-unsaved-draft',documentId:'document-1',baseRevision:0,title:'',body:'Unsaved 수학',rich:null,recoveryText:null,recordedAt:'2026-01-01T00:00:00Z'};
test('guest draft can retain incomplete title and has validated integrity',async()=>{
 const row=await makeDraftRow('tab-1',draft);
 assert.deepEqual((await verifyDraftRow(row)).draft,draft);
 row.draft.body='Changed';await assert.rejects(verifyDraftRow(row),/checksum/);
});
test('draft rejects unknown fields, invalid IDs and unvalidated rich content',async()=>{
 await assert.rejects(makeDraftRow('tab-1',{...draft,secret:'token'}),/Invalid/);
 await assert.rejects(makeDraftRow('../bad',draft),/Invalid/);
 await assert.rejects(makeDraftRow('tab-1',{...draft,rich:{version:3}}),/Unsupported/);
});

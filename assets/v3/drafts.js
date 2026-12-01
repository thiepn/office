import {documentId} from '../sync-contract.js';
import {validateRich} from '../rich-format.js';
import {recordFingerprint} from './legacy-bridge.js';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
export function validateGuestDraft(d){
 if(!exact(d,['kind','documentId','baseRevision','title','body','rich','recoveryText','recordedAt'])||d.kind!=='thiepn-office-unsaved-draft'||!Number.isSafeInteger(d.baseRevision)||d.baseRevision<0||typeof d.title!=='string'||d.title.length>120||typeof d.body!=='string'||d.body.length>200000||!(d.recoveryText===null||typeof d.recoveryText==='string'&&d.recoveryText.length<=2000000)||typeof d.recordedAt!=='string'||d.recordedAt.length>40||!Number.isFinite(Date.parse(d.recordedAt)))throw Error('Invalid guest recovery draft.');
 documentId(d.documentId);
 if(d.rich!==null){
  validateRich(d.rich,true);
  if(d.recoveryText===null&&d.rich.originalMarkdown!==d.body)throw Error('Draft original source mismatch.');
 }
 if(new TextEncoder().encode(JSON.stringify(d)).length>8000000)throw Error('Recovery draft exceeds the size limit.');
 return d;
}
export async function makeDraftRow(id,draft){
 documentId(id);validateGuestDraft(draft);
 const data=JSON.parse(JSON.stringify(draft));
 return {id,draft:data,sha256:await recordFingerprint(data)};
}
export async function verifyDraftRow(row){
 if(!exact(row,['id','draft','sha256']))throw Error('Invalid recovery draft row.');
 documentId(row.id);validateGuestDraft(row.draft);
 if(row.sha256!==await recordFingerprint(row.draft))throw Error('Recovery draft checksum mismatch.');
 return row;
}

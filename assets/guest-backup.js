import {fingerprint} from './portable-backup.js';
import {validateSyncDocument} from './sync-contract.js';
const MAX=64000000;
function validate(records){
 if(!Array.isArray(records)||records.length>500)throw Error('Backup requires at most 500 documents.');
 const ids=new Set();for(const d of records){validateSyncDocument(d,true);if(ids.has(d.id))throw Error('Duplicate document ID.');ids.add(d.id);}
 return records;
}
export async function createGuestBackup(records){
 const payload={kind:'thiepn-office-guest-workspace',version:1,records:JSON.parse(JSON.stringify(records))};
 validate(payload.records);
 if(new TextEncoder().encode(JSON.stringify(payload)).length>MAX-100)throw Error('Workspace exceeds the backup limit; no incomplete backup created.');
 return {...payload,sha256:await fingerprint(payload)};
}
export async function parseGuestBackup(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX)throw Error('Backup exceeds the 64 MB limit.');
 let value;try{value=JSON.parse(text);}catch{throw Error('Invalid backup JSON.');}
 if(!value||value.kind!=='thiepn-office-guest-workspace'||value.version!==1||Object.keys(value).sort().join('|')!=='kind|records|sha256|version')throw Error('Unsupported guest workspace backup.');
 const {sha256,...payload}=value;if(sha256!==await fingerprint(payload))throw Error('Workspace backup checksum mismatch.');
 return validate(value.records);
}

// Independent read-only reader. Opening it never performs a schema upgrade.
import {DB_NAME} from '../store.js';
import {recoverPersistedRecord} from './native-document.js';
import {validateSyncDocument} from '../sync-contract.js';
import {verifyDraftRow} from './drafts.js';
import {createGuestBackup} from '../guest-backup.js';
import {ARCHIVE_STORES,validateWorkspaceSnapshot} from './workspace-archive.js';
const get=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
export function openRecoveryReader(name=DB_NAME){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(name);
  req.onupgradeneeded=()=>req.transaction.abort();
  req.onerror=()=>reject(Error('No readable Office database is available.'));
  req.onblocked=()=>reject(Error('Office database is blocked by another tab.'));
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(new RecoveryReader(db));};
 });
}
async function read(db,names,work){
 const tx=db.transaction(names,'readonly');
 const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??Error('Recovery read aborted.'));});
 try{const value=await work(tx);await done;return value;}catch(e){try{await done;}catch{}throw e;}
}
export class RecoveryReader{
 constructor(db){this.db=db;}
 close(){this.db.close();}
 has(name){return this.db.objectStoreNames.contains(name);}
 async inventory(){
  const names=['documents','v3Documents','v3Drafts'].filter(n=>this.has(n));
  if(!names.includes('documents'))throw Error('Unknown Office database schema.');
  return read(this.db,names,async tx=>{
   const rows=await Promise.all(names.map(n=>get(tx.objectStore(n).getAllKeys())));
   const keys=Object.fromEntries(names.map((name,i)=>[name,rows[i]]));
   return {legacy:keys.documents??[],native:keys.v3Documents??[],drafts:keys.v3Drafts??[]};
  });
 }
 async snapshotWorkspace(){
  const names=Array.from(this.db.objectStoreNames);
  if(!names.includes('documents'))throw Error('Unknown Office database schema.');
  const result=await read(this.db,names,async tx=>{
   const rows=await Promise.all(names.map(n=>get(tx.objectStore(n).getAll())));
   const all=Object.fromEntries(names.map((n,i)=>[n,rows[i]]));
   for(const n of names)if(!ARCHIVE_STORES.includes(n)&&n!=='v3SearchIndex'&&all[n].length)throw Error('Unsupported nonempty store: '+n);
   return Object.fromEntries(ARCHIVE_STORES.map(n=>[n,all[n]??[]]));
  });
  return validateWorkspaceSnapshot(result);
 }
 async original(id){
  const row=await read(this.db,['documents'],tx=>get(tx.objectStore('documents').get(id)));
  if(!row)throw Error('Protected legacy record not found.');
  return validateSyncDocument(row,true);
 }
 async nativeBundle(id){
  if(!this.has('v3Documents'))throw Error('Native storage unavailable.');
  return read(this.db,['v3Documents','v3Revisions','v3Assets'],async tx=>{
   const document=await get(tx.objectStore('v3Documents').get(id));
   if(!document)throw Error('Native record not found.');
   const revision=await get(tx.objectStore('v3Revisions').get(id));
   if(!revision||!Array.isArray(document.assetRefs)||document.assetRefs.length>10000)throw Error('Native manifest is incomplete.');
   const assets=await Promise.all(document.assetRefs.map(hash=>get(tx.objectStore('v3Assets').get(hash))));
   if(assets.some(a=>!a))throw Error('Missing native asset bytes.');
   return {document,revisions:revision.history,assets};
  });
 }
 async current(id){return recoverPersistedRecord(await this.nativeBundle(id));}
 async draft(id){
  const row=await read(this.db,['v3Drafts'],tx=>get(tx.objectStore('v3Drafts').get(id)));
  return (await verifyDraftRow(row)).draft;
 }
 async compatibilityBackup(record){return createGuestBackup([record]);}
}

// Additive guest storage foundation. The current V2 app does not open this API.
import {DB_NAME} from '../store.js';
import {canonicalJSON,packLegacyRecord,recoverLegacyRecord,verifyLegacyAsset} from './legacy-bridge.js';
export const V3_DB_VERSION=2;
export const V3_STORES=Object.freeze({
 v3Documents:'id',v3Assets:'id',v3Revisions:'id',v3Projects:'id',v3Sources:'id',
 v3Drafts:'id',v3SearchIndex:'id',v3Settings:'id',v3MigrationJournal:'id'
});
export function openV3Database(name=DB_NAME){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(name,V3_DB_VERSION);let blocked=false;
  req.onupgradeneeded=()=>{
   if(blocked){req.transaction.abort();return;}
   const db=req.result;
   if(!db.objectStoreNames.contains('documents'))db.createObjectStore('documents',{keyPath:'id'});
   for(const [name,keyPath] of Object.entries(V3_STORES))if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath});
  };
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>{blocked=true;reject(Error('Close other Office tabs before upgrading storage.'));};
  req.onsuccess=()=>{const db=req.result;if(blocked){db.close();return;}db.onversionchange=()=>db.close();resolve(new V3MigrationStore(db));};
 });
}
const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
function completed(tx){
 return new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('Storage transaction aborted.'));tx.onerror=()=>reject(tx.error??Error('Storage transaction failed.'));
 });
}
async function read(db,stores,work){
 const tx=db.transaction(stores,'readonly'),done=completed(tx);
 try{const result=await work(tx);await done;return result;}catch(e){try{await done;}catch{}throw e;}
}
export class V3MigrationStore{
 constructor(db){this.db=db;}
 close(){this.db.close();}
 legacy(id){return read(this.db,['documents'],tx=>request(tx.objectStore('documents').get(id)));}
 listLegacy(){return read(this.db,['documents'],tx=>request(tx.objectStore('documents').getAllKeys()));}
 async readBundle(id){
  return read(this.db,['v3Documents','v3Revisions','v3Assets'],async tx=>{
   const document=await request(tx.objectStore('v3Documents').get(id));
   if(!document)return null;
   const revisions=await request(tx.objectStore('v3Revisions').get(id));
   if(!revisions)throw Error('Missing revision bundle.');
   const assets=await Promise.all(document.assetRefs.map(key=>request(tx.objectStore('v3Assets').get(key))));
   if(assets.some(a=>!a))throw Error('Missing asset bytes.');
   return {document,revisions:revisions.history,assets};
  });
 }
 async recover(id){const bundle=await this.readBundle(id);return bundle?recoverLegacyRecord(bundle):null;}
 async migrateLegacy(id){
  const source=await this.legacy(id);if(!source)throw Error('Legacy document not found.');
  const bundle=await packLegacyRecord(source);
  const stores=['documents','v3Documents','v3Assets','v3Revisions','v3MigrationJournal'];
  // Cryptography and validation happen outside the transaction. Re-check the
  // complete original record inside the write transaction, not just revision.
  const snapshot=canonicalJSON(source);
  const tx=this.db.transaction(stores,'readwrite'),done=completed(tx);
  let result;
  try{
   const current=await request(tx.objectStore('documents').get(id));
   if(!current||canonicalJSON(current)!==snapshot)throw Error('Legacy document changed during migration.');
   const docs=tx.objectStore('v3Documents'),old=await request(docs.get(id));
   if(old){
    if(old.sourceHash!==bundle.document.sourceHash)throw Error('V3 document already exists with different content.');
    result={id,created:false};
   }else{
    const assets=tx.objectStore('v3Assets');
    for(const asset of bundle.assets){
     const found=await request(assets.get(asset.id));
     if(found){
      // Byte comparison is synchronous; do not await WebCrypto inside an IDB transaction.
      if(found.mime!==asset.mime||found.width!==asset.width||found.height!==asset.height||!(found.bytes instanceof Uint8Array)||found.bytes.length!==asset.bytes.length||!found.bytes.every((b,i)=>b===asset.bytes[i]))throw Error('Existing asset bytes conflict.');
     }else await request(assets.add(asset));
    }
    await request(docs.add(bundle.document));
    await request(tx.objectStore('v3Revisions').add({id,history:bundle.revisions}));
    await request(tx.objectStore('v3MigrationJournal').add({id,sourceHash:bundle.document.sourceHash,sourceRevision:source.revision,state:'committed'}));
    result={id,created:true};
   }
   await done;
  }catch(e){try{tx.abort();}catch{}try{await done;}catch{}throw e;}
  // Idempotent migration must verify the stored bundle, not just its journal.
  const recovered=await this.recover(id);
  if(!recovered||canonicalJSON(recovered)!==snapshot)throw Error('Stored bridge recovery mismatch; legacy source retained.');
  return result;
 }
}

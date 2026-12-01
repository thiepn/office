// Additive guest storage and active native persistence for the compatible editor grammar.
import {DB_NAME} from '../store.js';
import {canonicalJSON,packLegacyRecord,recoverLegacyRecord} from './legacy-bridge.js';
import {packNativeRecord,recoverPersistedRecord} from './native-document.js';
import {create,revise,Conflict} from '../model.js';
import {validateSyncDocument,documentId} from '../sync-contract.js';
import {makeDraftRow,verifyDraftRow} from './drafts.js';
import {ARCHIVE_STORES,validateWorkspaceSnapshot} from './workspace-archive.js';
import {extendRetainedHistory,validateRetainedIndex,recoverRetainedSnapshot} from './revision-history.js';
import {createManuscript,reviseManuscript,validateManuscript} from './manuscript-model.js';
import {SOURCE_LIBRARY_LIMIT,validateLibrarySource,sourceSignature,normalizedDOI} from './source-library.js';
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
const allStores=['documents','v3Documents','v3Assets','v3Revisions','v3MigrationJournal'];
async function write(db,stores,work){
 const tx=db.transaction(stores,'readwrite'),done=completed(tx);
 try{const result=await work(tx);await done;return result;}
 catch(e){try{tx.abort();}catch{}try{await done;}catch{}throw e;}
}
async function readBundleIn(tx,document){
 const row=await request(tx.objectStore('v3Revisions').get(document.id));
 if(!row)throw Error('Missing revision bundle.');
 if(!Array.isArray(document.assetRefs)||document.assetRefs.length>10000)throw Error('Invalid asset manifest.');
 const assets=await Promise.all(document.assetRefs.map(key=>request(tx.objectStore('v3Assets').get(key))));
 if(assets.some(a=>!a))throw Error('Missing asset bytes.');
 return {document,revisions:row.history,assets};
}
async function putBundle(tx,bundle,retained){
 const assets=tx.objectStore('v3Assets');
 for(const asset of bundle.assets){
  const found=await request(assets.get(asset.id));
  if(found){
   if(found.mime!==asset.mime||found.width!==asset.width||found.height!==asset.height||!(found.bytes instanceof Uint8Array)||found.bytes.length!==asset.bytes.length||!found.bytes.every((b,i)=>b===asset.bytes[i]))throw Error('Existing asset bytes conflict.');
  }else await request(assets.add(asset));
 }
 await request(tx.objectStore('v3Documents').put(bundle.document));
 await request(tx.objectStore('v3Revisions').put({id:bundle.document.id,history:bundle.revisions,...(retained?{retained}:{})}));
}
export class V3MigrationStore{
 constructor(db){this.db=db;}
 close(){this.db.close();}
 legacy(id){return read(this.db,['documents'],tx=>request(tx.objectStore('documents').get(id)));}
 listLegacy(){return read(this.db,['documents'],tx=>request(tx.objectStore('documents').getAllKeys()));}
 async readBundle(id){
  return read(this.db,['v3Documents','v3Revisions','v3Assets'],async tx=>{
   const document=await request(tx.objectStore('v3Documents').get(id));
   return document?readBundleIn(tx,document):null;
  });
 }
 async recover(id){const bundle=await this.readBundle(id);return bundle?recoverPersistedRecord(bundle):null;}
 async state(id){
  const result=await read(this.db,['documents','v3Documents','v3Revisions','v3Assets'],async tx=>{
   const native=await request(tx.objectStore('v3Documents').get(id));
   if(native){const revisionRow=await request(tx.objectStore('v3Revisions').get(id));if(!revisionRow)throw Error('Missing revision bundle.');validateRetainedIndex(revisionRow,native);return {native,bundle:await readBundleIn(tx,native),revisionRow,legacy:null};}
   return {native:null,bundle:null,legacy:(await request(tx.objectStore('documents').get(id)))??null};
  });
  const record=result.bundle?await recoverPersistedRecord(result.bundle):result.legacy;
  if(record)validateSyncDocument(record,true);
  return {...result,record};
 }
 async get(id){return (await this.state(id)).record??undefined;}
 async list(){
  const keys=await read(this.db,['documents','v3Documents'],async tx=>{
   const [legacy,native]=await Promise.all([request(tx.objectStore('documents').getAllKeys()),request(tx.objectStore('v3Documents').getAllKeys())]);
   return [...new Set([...legacy,...native])];
  });
  const rows=[];for(const id of keys){const record=await this.get(id);if(record)rows.push(record);}return rows;
 }
 async add(title,body,rich,profile=null){
  const record=create(crypto.randomUUID(),title,body,new Date().toISOString(),rich,true),bundle=await packNativeRecord(record,profile);
  await write(this.db,allStores,async tx=>{
   if(await request(tx.objectStore('documents').getKey(record.id))!==undefined||await request(tx.objectStore('v3Documents').getKey(record.id))!==undefined)throw Error('Document ID collision.');
   await putBundle(tx,bundle);
  });
  return record;
 }
 async save(id,expected,patch){
  const state=await this.state(id);
  if(!state.record||state.record.revision!==expected)throw new Conflict();
  const next=revise(state.record,expected,patch,new Date().toISOString(),true);
  if(next===state.record)return next;
  const previous=state.native?.encoding==='office-native-3'?state.native:null;
  const bundle=await packNativeRecord(next,previous);
  const extended=await extendRetainedHistory(state.record,previous,state.revisionRow?.retained??[]);
  const allAssets=[...new Map([...bundle.assets,...extended.assets].map(a=>[a.id,a])).values()];
  await write(this.db,allStores,async tx=>{
   const current=await request(tx.objectStore('v3Documents').get(id));
   if(state.native){
    if(!current||canonicalJSON(current)!==canonicalJSON(state.native))throw new Conflict();
    const revisions=await request(tx.objectStore('v3Revisions').get(id));
    if(!revisions||canonicalJSON(revisions)!==canonicalJSON(state.revisionRow))throw new Conflict();
   }else{
    const original=await request(tx.objectStore('documents').get(id));
    if(current||!original||canonicalJSON(original)!==canonicalJSON(state.legacy))throw new Conflict();
    await request(tx.objectStore('v3MigrationJournal').put({id,sourceRevision:state.legacy.revision,state:'native-committed',originalProtected:true}));
   }
   await putBundle(tx,{...bundle,assets:allAssets},extended.retained);
  });
  return next;
 }
 async listRevisions(id){
  const state=await this.state(id);if(!state.record)throw Error('Document not found.');
  const rows=new Map(state.record.history.map(r=>[r.revision,{revision:r.revision,title:r.title,updatedAt:r.updatedAt}]));
  for(const d of state.revisionRow?.retained??[])rows.set(d.revision,{revision:d.revision,title:d.title,updatedAt:d.updatedAt});
  return [...rows.values()].sort((a,b)=>b.revision-a.revision);
 }
 async recoverRevisionAsCopy(id,revision){
  const state=await this.state(id);if(!state.record)throw Error('Document not found.');
  const snapshot=state.revisionRow?.retained?.find(d=>d.revision===revision);
  let row,profile=null;
  if(snapshot){
   const assets=await read(this.db,['v3Assets'],tx=>Promise.all(snapshot.assetRefs.map(h=>request(tx.objectStore('v3Assets').get(h)))));
   if(assets.some(a=>!a))throw Error('Missing retained revision asset.');
   row=await recoverRetainedSnapshot(snapshot,assets);profile=snapshot;
  }else row=state.record.history.find(r=>r.revision===revision);
  if(!row)throw Error('Revision no longer available.');
  return this.add((row.title.slice(0,90)+' (revision '+revision+')').slice(0,120),row.body,row.rich,profile);
 }
 async restore(records){
  if(!Array.isArray(records)||records.length>500)throw Error('Invalid workspace backup.');
  const seen=new Set(),prepared=[];
  for(const record of records){
   validateSyncDocument(record,true);
   if(seen.has(record.id))throw Error('Duplicate document ID.');
   seen.add(record.id);prepared.push(await packNativeRecord(record));
  }
  await write(this.db,allStores,async tx=>{
   const legacy=tx.objectStore('documents'),native=tx.objectStore('v3Documents');
   for(const id of seen)if(await request(legacy.getKey(id))!==undefined||await request(native.getKey(id))!==undefined)throw Error('Backup contains an existing document ID. Nothing was restored.');
   for(let i=0;i<records.length;i++){
    // Preserve restored legacy history independently of the active compatibility retention window.
    await request(legacy.add(records[i]));await putBundle(tx,prepared[i]);
    await request(tx.objectStore('v3MigrationJournal').add({id:records[i].id,sourceRevision:records[i].revision,state:'native-committed',originalProtected:true}));
   }
  });
  return records.length;
 }
 async listProjects(){
  const rows=await read(this.db,['v3Projects'],tx=>request(tx.objectStore('v3Projects').getAll()));
  return rows.map(validateManuscript).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
 }
 async createProject(title){
  const p=createManuscript(crypto.randomUUID(),title);
  await write(this.db,['v3Projects'],tx=>request(tx.objectStore('v3Projects').add(p)));return p;
 }
 async saveProject(id,expected,patch){
  documentId(id);
  return write(this.db,['v3Projects','documents','v3Documents'],async tx=>{
   const projects=tx.objectStore('v3Projects'),old=await request(projects.get(id));if(!old||old.revision!==expected)throw new Conflict();
   const next=reviseManuscript(validateManuscript(old),patch);
   for(const key of next.chapterIds)if(await request(tx.objectStore('v3Documents').getKey(key))===undefined&&await request(tx.objectStore('documents').getKey(key))===undefined)throw Error('Chapter document not found.');
   await request(projects.put(next));return next;
  });
 }
 async deleteProject(id,expected){
  documentId(id);return write(this.db,['v3Projects'],async tx=>{const s=tx.objectStore('v3Projects'),p=await request(s.get(id));if(!p||p.revision!==expected)throw new Conflict();await request(s.delete(id));return true;});
 }
 async snapshotProject(id){
  documentId(id);const snap=await read(this.db,['v3Projects','documents','v3Documents','v3Revisions','v3Assets'],async tx=>{
   const project=validateManuscript(await request(tx.objectStore('v3Projects').get(id))),rows=[];
   for(const key of project.chapterIds){
    const native=await request(tx.objectStore('v3Documents').get(key));
    if(native)rows.push({bundle:await readBundleIn(tx,native)});
    else{const record=await request(tx.objectStore('documents').get(key));if(!record)throw Error('Chapter document not found.');rows.push({record});}
   }
   return {project,rows};
  });
  const records=[];for(const row of snap.rows)records.push(row.bundle?await recoverPersistedRecord(row.bundle):validateSyncDocument(row.record,true));
  return {project:snap.project,records};
 }
 async listLibrarySources(){
  const rows=await read(this.db,['v3Sources'],tx=>request(tx.objectStore('v3Sources').getAll()));
  return rows.map(validateLibrarySource).sort((a,b)=>a.source.fields.title.localeCompare(b.source.fields.title));
 }
 async saveLibrarySource(source,origin=null){
  const row=validateLibrarySource({id:crypto.randomUUID(),source:JSON.parse(JSON.stringify(source)),addedAt:new Date().toISOString(),origin}),signature=sourceSignature(row.source);
  return write(this.db,['v3Sources'],async tx=>{
   const s=tx.objectStore('v3Sources'),rows=(await request(s.getAll())).map(validateLibrarySource);
   const same=rows.find(r=>sourceSignature(r.source)===signature);
   if(same)return {row:same,created:false,doiConflict:false};
   if(rows.length>=SOURCE_LIBRARY_LIMIT)throw Error('Workspace source library limit reached.');
   const doi=normalizedDOI(row.source);await request(s.add(row));
   return {row,created:true,doiConflict:Boolean(doi&&rows.some(r=>normalizedDOI(r.source)===doi))};
  });
 }
 async removeLibrarySource(id){
  documentId(id);return write(this.db,['v3Sources'],async tx=>{const s=tx.objectStore('v3Sources');if(await request(s.getKey(id))===undefined)throw Error('Workspace source not found.');await request(s.delete(id));return true;});
 }
 async snapshotWorkspace(){
  const names=[...ARCHIVE_STORES,'v3Settings','v3SearchIndex'];
  const snapshot=await read(this.db,names,async tx=>{
   const rows=await Promise.all(names.map(n=>request(tx.objectStore(n).getAll())));
   const result=Object.fromEntries(names.map((n,i)=>[n,rows[i]]));
   for(const name of names.filter(n=>!ARCHIVE_STORES.includes(n))){
    if(result[name].length&&name!=='v3SearchIndex')throw Error('Unsupported nonempty store: '+name);
    delete result[name];
   }
   return result;
  });
  return validateWorkspaceSnapshot(snapshot);
 }
 async restoreWorkspace(snapshot){
  snapshot=await validateWorkspaceSnapshot(snapshot);
  const ids=new Set([...snapshot.documents,...snapshot.v3Documents].map(d=>d.id));
  await write(this.db,[...ARCHIVE_STORES],async tx=>{
   for(const id of ids)if(await request(tx.objectStore('documents').getKey(id))!==undefined||await request(tx.objectStore('v3Documents').getKey(id))!==undefined)throw Error('Native archive contains an existing document ID. Nothing was restored.');
   for(const name of ARCHIVE_STORES){
    const store=tx.objectStore(name);
    for(const row of snapshot[name]){
     const found=await request(store.get(row.id));
     if(found!==undefined){
      if(name!=='v3Assets'||found.mime!==row.mime||found.width!==row.width||found.height!==row.height||!(found.bytes instanceof Uint8Array)||found.bytes.length!==row.bytes.length||!found.bytes.every((b,i)=>b===row.bytes[i]))throw Error('Native archive record collision. Nothing was restored.');
     }else await request(store.add(row));
    }
   }
  });
  return ids.size;
 }
 async saveDraft(id,draft){
  const row=await makeDraftRow(id,draft);
  await write(this.db,['v3Drafts'],tx=>request(tx.objectStore('v3Drafts').put(row)));
  return true;
 }
 async listDrafts(){
  const rows=await read(this.db,['v3Drafts'],tx=>request(tx.objectStore('v3Drafts').getAll()));
  return Promise.all(rows.map(verifyDraftRow));
 }
 async clearDraft(id){
  documentId(id);await write(this.db,['v3Drafts'],tx=>request(tx.objectStore('v3Drafts').delete(id)));return true;
 }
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

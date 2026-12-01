// Native guest revision snapshots. Keep the existing 12-entry compatibility contract.
import {packNativeRecord,recoverNativeRecord} from './native-document.js';
export const RETAINED_REVISIONS=100;
export function validateRetainedIndex(row,current){
 const entries=row.retained??[];
 if(!Array.isArray(entries)||entries.length>RETAINED_REVISIONS)throw Error('Invalid retained revision index.');
 let previous=-1;
 for(const d of entries){
  if(!d||d.encoding!=='office-native-3'||d.id!==current.id||!Number.isSafeInteger(d.revision)||d.revision<=previous||d.revision>=current.revision||!Array.isArray(d.assetRefs)||d.assetRefs.length>10000)throw Error('Invalid retained revision identity.');
  previous=d.revision;
 }
 return entries;
}
export async function extendRetainedHistory(record,previous,retained=[]){
 const byRevision=new Map(retained.map(d=>[d.revision,d])),assets=new Map();
 // Seed any still-available older compatibility snapshots; they predate native
 // style metadata, so use defaults rather than falsely attributing later styles.
 for(const row of [...record.history,record]){
  if(byRevision.has(row.revision))continue;
  const snapshot={schemaVersion:1,id:record.id,createdAt:record.createdAt,revision:row.revision,title:row.title,body:row.body,updatedAt:row.updatedAt,trashed:row.trashed,history:[],...(row.rich?{rich:row.rich}:{}),...(row.library?{library:row.library}:{})};
  const b=await packNativeRecord(snapshot,row===record?previous:null);
  byRevision.set(row.revision,b.document);for(const asset of b.assets)assets.set(asset.id,asset);
 }
 return {retained:[...byRevision.values()].sort((a,b)=>a.revision-b.revision).slice(-RETAINED_REVISIONS),assets:[...assets.values()]};
}
export function recoverRetainedSnapshot(document,assets){return recoverNativeRecord({document,revisions:[],assets});}

// Workspace sources are immutable saved snapshots, not live citation links.
import {validateSource,validateResearchAttrs} from '../research-format.js';
import {canonicalJSON} from './legacy-bridge.js';
import {documentId} from '../sync-contract.js';
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===ks.slice().sort().join('|');
export const SOURCE_LIBRARY_LIMIT=1000;
export function validateLibrarySource(row){
 if(!exact(row,['id','source','addedAt','origin'])||typeof row.addedAt!=='string'||row.addedAt.length>40||!Number.isFinite(Date.parse(row.addedAt)))throw Error('Invalid workspace source record.');
 documentId(row.id);validateSource(row.source);
 if(row.origin!==null){
  if(!exact(row.origin,['documentId','revision'])||!Number.isSafeInteger(row.origin.revision)||row.origin.revision<0)throw Error('Invalid source provenance.');
  documentId(row.origin.documentId);
 }
 return row;
}
export function sourceSignature(source){
 validateSource(source);
 return canonicalJSON({type:source.type,key:source.key,fields:source.fields});
}
export function normalizedDOI(source){
 return (source.fields.doi??'').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^doi:\s*/i,'').toLowerCase();
}
export function copyLibrarySource(row,existing,makeId=()=>crypto.randomUUID()){
 validateLibrarySource(row);validateResearchAttrs('researchCatalog',{sources:existing});
 const source=row.source,signature=sourceSignature(source),same=existing.find(s=>sourceSignature(s)===signature);
 if(same)return {sources:existing,source:same,created:false,keyChanged:false,doiConflict:false};
 const keys=new Set(existing.map(s=>s.key)),doi=normalizedDOI(source);let key=source.key,n=2;
 while(keys.has(key)){const suffix='-'+n++;key=source.key.slice(0,80-suffix.length)+suffix;}
 const copy={...source,id:makeId(),key,fields:{...source.fields}};
 const sources=[...existing,copy];validateResearchAttrs('researchCatalog',{sources});
 return {sources,source:copy,created:true,keyChanged:key!==source.key,doiConflict:Boolean(doi&&existing.some(s=>normalizedDOI(s)===doi))};
}

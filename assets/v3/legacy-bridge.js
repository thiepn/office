// Reversible bridge for the *existing* V1/V2 guest schema. Not a V3 editor validator.
import {validateSyncDocument} from '../sync-contract.js';
import {imageBytes,imageSource,imageDimensions} from '../page-format.js';

const copy=x=>JSON.parse(JSON.stringify(x));
const encoder=new TextEncoder();
const hashPattern=/^[0-9a-f]{64}$/;
export function canonicalJSON(value){
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonicalJSON).join(',')+']';
 return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';
}
export async function sha256(bytes){
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
export const recordFingerprint=record=>sha256(encoder.encode(canonicalJSON(record)));
function* images(node){
 if(!node)return;
 if(node.type==='officeImage')yield node;
 for(const child of node.content??[])yield* images(child);
}
function* rows(record){yield record;yield* record.history;}
function sameKeys(value,keys){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('|')===keys.slice().sort().join('|');}
export async function verifyLegacyAsset(asset){
 if(!sameKeys(asset,['id','mime','bytes','width','height'])||!hashPattern.test(asset.id)||!['png','jpeg'].includes(asset.mime)||!(asset.bytes instanceof Uint8Array)||asset.bytes.byteLength>240000)throw Error('Invalid legacy asset.');
 const dims=imageDimensions(asset.bytes,asset.mime);
 if(dims.w!==asset.width||dims.h!==asset.height||await sha256(asset.bytes)!==asset.id)throw Error('Asset integrity mismatch.');
 return asset;
}
export async function packLegacyRecord(source){
 validateSyncDocument(source,true);
 const original=copy(source),record=copy(source),assets=new Map();
 for(const row of rows(record)){
  for(const node of images(row.rich?.content)){
   const {src,alt,width}=node.attrs;
   const data=imageBytes(src),id=await sha256(data.bytes);
   const asset={id,mime:data.mime,bytes:data.bytes,width:data.w,height:data.h};
   const existing=assets.get(id);
   if(existing&&existing.mime!==asset.mime)throw Error('Conflicting asset MIME.');
   assets.set(id,existing??asset);
   const canonical=imageSource(data.bytes,data.mime);
   // Valid older data URLs can have noncanonical padding bits. Keep the exact
   // original only when needed to preserve reversible source representation.
   node.attrs={assetId:id,alt,width,...(src!==canonical?{legacyDataUrl:src}:{})};
  }
 }
 const sourceHash=await recordFingerprint(original);
 const history=record.history;delete record.history;
 const document={schemaVersion:3,encoding:'office-legacy-bridge-1',id:record.id,revision:record.revision,sourceHash,record,assetRefs:[...assets.keys()].sort()};
 const bundle={document,revisions:history,assets:[...assets.values()]};
 await recoverLegacyRecord(bundle);
 return bundle;
}
export async function recoverLegacyRecord(bundle){
 if(!sameKeys(bundle,['document','revisions','assets']))throw Error('Invalid bridge package.');
 const {document:d,revisions,assets}=bundle;
 if(!sameKeys(d,['schemaVersion','encoding','id','revision','sourceHash','record','assetRefs'])||d.schemaVersion!==3||d.encoding!=='office-legacy-bridge-1'||!hashPattern.test(d.sourceHash)||d.record?.id!==d.id||d.record?.revision!==d.revision||Object.hasOwn(d.record,'history')||!Array.isArray(revisions)||revisions.length>12||!Array.isArray(d.assetRefs)||!Array.isArray(assets))throw Error('Invalid bridge document.');
 const map=new Map();
 for(const asset of assets){
  await verifyLegacyAsset(asset);
  if(map.has(asset.id))throw Error('Duplicate asset.');
  map.set(asset.id,asset);
 }
 const record={...copy(d.record),history:copy(revisions)},used=new Set();
 for(const row of rows(record)){
  for(const node of images(row.rich?.content)){
   const a=node.attrs;
   if(!sameKeys(a,Object.hasOwn(a??{},'legacyDataUrl')?['assetId','alt','width','legacyDataUrl']:['assetId','alt','width']))throw Error('Invalid asset reference.');
   const asset=map.get(a.assetId);
   if(!asset)throw Error('Missing asset: '+a.assetId);
   used.add(a.assetId);
   let src=imageSource(asset.bytes,asset.mime);
   if(a.legacyDataUrl!==undefined){
    const legacy=imageBytes(a.legacyDataUrl);
    if(legacy.mime!==asset.mime||await sha256(legacy.bytes)!==asset.id)throw Error('Legacy encoding mismatch.');
    src=a.legacyDataUrl;
   }
   node.attrs={src,alt:a.alt,width:a.width};
  }
 }
 const expected=[...used].sort();
 if(canonicalJSON(expected)!==canonicalJSON(d.assetRefs)||used.size!==map.size)throw Error('Asset reference manifest mismatch.');
 validateSyncDocument(record,true);
 if(await recordFingerprint(record)!==d.sourceHash)throw Error('Legacy record checksum mismatch.');
 return record;
}

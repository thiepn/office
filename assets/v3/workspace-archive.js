// Native guest archive v1: lossless for the current implemented storage profile.
// All authoritative records are included; future nonempty stores fail closed.
import {zipStore,readWordPackage} from '../word-format.js';
import {sha256,canonicalJSON,verifyLegacyAsset} from './legacy-bridge.js';
import {recoverPersistedRecord} from './native-document.js';
import {verifyDraftRow} from './drafts.js';
import {validateRetainedIndex,recoverRetainedSnapshot} from './revision-history.js';
import {validateManuscript} from './manuscript-model.js';
import {validateLibrarySource} from './source-library.js';
import {validateSyncDocument,documentId} from '../sync-contract.js';
export const ARCHIVE_MAX=96000000;
const limits={max:ARCHIVE_MAX,expanded:ARCHIVE_MAX,maxEntries:12000};
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const hash=/^[a-f0-9]{64}$/;
export const ARCHIVE_STORES=Object.freeze(['documents','v3Documents','v3Revisions','v3Assets','v3Drafts','v3MigrationJournal','v3Projects','v3Sources']);
const dirs={documents:'originals',v3Documents:'documents',v3Revisions:'revisions',v3Drafts:'drafts',v3MigrationJournal:'migration',v3Projects:'projects',v3Sources:'sources'};
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===ks.slice().sort().join('|');
function checkJournal(j){
 documentId(j.id);
 if(!Number.isSafeInteger(j.sourceRevision)||j.sourceRevision<0)throw Error('Invalid migration journal revision.');
 if(j.state==='committed'&&exact(j,['id','sourceHash','sourceRevision','state'])&&hash.test(j.sourceHash))return;
 if(j.state==='native-committed'&&exact(j,['id','sourceRevision','state','originalProtected'])&&j.originalProtected===true)return;
 throw Error('Unknown migration journal format.');
}
export async function validateWorkspaceSnapshot(snapshot){
 if(exact(snapshot,ARCHIVE_STORES.filter(n=>!['v3Projects','v3Sources'].includes(n))))snapshot={...snapshot,v3Projects:[],v3Sources:[]};
 else if(exact(snapshot,ARCHIVE_STORES.filter(n=>n!=='v3Sources')))snapshot={...snapshot,v3Sources:[]};
 if(!exact(snapshot,ARCHIVE_STORES))throw Error('Unsupported workspace storage profile.');
 const maps={};
 for(const name of ARCHIVE_STORES){
  const rows=snapshot[name];if(!Array.isArray(rows)||rows.length>(name==='v3Assets'?8000:1000))throw Error('Workspace record limit exceeded: '+name);
  const map=new Map();for(const row of rows){if(name==='v3Assets'){await verifyLegacyAsset(row);}else documentId(row?.id);
   if(map.has(row.id))throw Error('Duplicate workspace record ID.');map.set(row.id,row);}
  maps[name]=map;
 }
 for(const row of maps.documents.values())validateSyncDocument(row,true);
 for(const d of maps.v3Documents.values()){
  const r=maps.v3Revisions.get(d.id);
  if(!exact(r,Object.hasOwn(r??{},'retained')?['id','history','retained']:['id','history'])||!Array.isArray(d.assetRefs)||d.assetRefs.length>8000)throw Error('Incomplete native document bundle.');
  const assets=d.assetRefs.map(h=>maps.v3Assets.get(h));if(assets.some(a=>!a))throw Error('Missing native image asset.');
  await recoverPersistedRecord({document:d,revisions:r.history,assets});
  for(const snapshot of validateRetainedIndex(r,d)){
   const bytes=snapshot.assetRefs.map(h=>maps.v3Assets.get(h));if(bytes.some(a=>!a))throw Error('Missing retained revision asset.');
   await recoverRetainedSnapshot(snapshot,bytes);
  }
 }
 for(const id of maps.v3Revisions.keys())if(!maps.v3Documents.has(id))throw Error('Unattached revision bundle.');
 for(const d of maps.v3Drafts.values())await verifyDraftRow(d);
 for(const row of maps.v3Sources.values())validateLibrarySource(row);
 for(const project of maps.v3Projects.values()){
  validateManuscript(project);for(const id of project.chapterIds)if(!maps.documents.has(id)&&!maps.v3Documents.has(id))throw Error('Manuscript archive chapter is missing.');
 }
 for(const j of maps.v3MigrationJournal.values()){
  checkJournal(j);const original=maps.documents.get(j.id),native=maps.v3Documents.get(j.id);
  if(!original||!native||original.revision!==j.sourceRevision)throw Error('Migration recovery record missing.');
 }
 return snapshot;
}
export async function createWorkspaceArchive(snapshot){
 snapshot=await validateWorkspaceSnapshot(snapshot);
 const files=Object.create(null),entries=[];
 let total=0;
 async function put(path,data){
  if(Object.hasOwn(files,path))throw Error('Duplicate archive entry.');
  total+=data.length;if(total>ARCHIVE_MAX-1000000||entries.length>=limits.maxEntries-1)throw Error('Workspace exceeds the native archive limit; no partial backup was created.');
  files[path]=data;entries.push({path,bytes:data.length,sha256:await sha256(data)});
 }
 const json=(path,value)=>put(path,enc.encode(canonicalJSON(value)));
 for(const name of ARCHIVE_STORES){
  for(const row of [...snapshot[name]].sort((a,b)=>a.id.localeCompare(b.id))){
   if(name==='v3Assets'){
    const {bytes,...meta}=row;await json('assets/'+row.id+'.json',meta);await put('assets/'+row.id+'.bin',bytes);
   }else await json(dirs[name]+'/'+row.id+'.json',row);
  }
 }
 files['manifest.json']=enc.encode(canonicalJSON({kind:'thiepn-office-native-workspace',version:3,profile:'compatible-3-research',entries}));
 return zipStore(files,{expanded:ARCHIVE_MAX});
}
export async function parseWorkspaceArchive(bytes){
 const zip=await readWordPackage(bytes,limits);
 const manifest=JSON.parse(await zip.get('manifest.json'));
 if(!exact(manifest,['kind','version','profile','entries'])||manifest.kind!=='thiepn-office-native-workspace'||!((manifest.version===1&&manifest.profile==='compatible-3')||(manifest.version===2&&manifest.profile==='compatible-3-projects')||(manifest.version===3&&manifest.profile==='compatible-3-research'))||!Array.isArray(manifest.entries)||manifest.entries.length!==zip.names.length-1)throw Error('Unsupported native workspace archive.');
 const data=new Map();
 for(const entry of manifest.entries){
  if(!exact(entry,['path','bytes','sha256'])||typeof entry.path!=='string'||!Number.isSafeInteger(entry.bytes)||entry.bytes<0||!hash.test(entry.sha256)||! /^(originals|documents|revisions|drafts|migration|assets|projects|sources)\/[A-Za-z0-9-]{1,80}\.(json|bin)$/.test(entry.path)||data.has(entry.path))throw Error('Invalid archive manifest entry.');
  if((manifest.version===1&&entry.path.startsWith('projects/'))||(manifest.version<3&&entry.path.startsWith('sources/')))throw Error('Unexpected project in legacy archive.');
  const body=await zip.get(entry.path,true,true);
  if(body.length!==entry.bytes||await sha256(body)!==entry.sha256)throw Error('Archive file integrity mismatch: '+entry.path);
  data.set(entry.path,body);
 }
 if(zip.names.some(n=>n!=='manifest.json'&&!data.has(n)))throw Error('Unlisted archive entry.');
 const snapshot=Object.fromEntries(ARCHIVE_STORES.map(n=>[n,[]]));
 const used=new Set();
 function json(path){used.add(path);return JSON.parse(dec.decode(data.get(path)));}
 for(const path of data.keys()){
  if(path.startsWith('assets/')&&path.endsWith('.json')){
   const meta=json(path),base=path.slice(0,-5),binary=base+'.bin';
   if(!exact(meta,['id','mime','width','height'])||base!=='assets/'+meta.id||!data.has(binary))throw Error('Invalid asset archive pair.');
   used.add(binary);snapshot.v3Assets.push({...meta,bytes:data.get(binary)});
  }else if(!path.startsWith('assets/')){
   const name=Object.keys(dirs).find(n=>path.startsWith(dirs[n]+'/'));
   if(!name||!path.endsWith('.json'))throw Error('Unexpected archive entry.');
   const row=json(path);if(path!==dirs[name]+'/'+row.id+'.json')throw Error('Archive record identity mismatch.');
   snapshot[name].push(row);
  }
 }
 if(used.size!==data.size)throw Error('Unpaired archive entry.');
 return validateWorkspaceSnapshot(snapshot);
}

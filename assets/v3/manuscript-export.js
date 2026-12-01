// Assemble a read-only manuscript projection from a consistent storage snapshot.
// IDs are deterministically namespaced; references and bibliography are global.
import {validateManuscript} from './manuscript-model.js';
import {validateSyncDocument} from '../sync-contract.js';
import {validateRich} from '../rich-format.js';
import {academicIndex} from '../academic-format.js';
import {PAGE_DEFAULTS} from '../page-format.js';
import {DEFAULT_LAYOUT} from '../authoring-format.js';
import {sha256,recordFingerprint} from './legacy-bridge.js';
import {exportTypstProject} from './typst-export.js';
import {defaultLinkedStyles,blockStylePreset} from './paragraph-presets.js';
const utf=new TextEncoder();
async function namespacedId(docId,kind,old){
 const h=await sha256(utf.encode(docId+'\u0000'+kind+'\u0000'+old));
 return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
}
export async function exportManuscriptProject({project,records}){
 validateManuscript(project);
 if(!project.chapterIds.length||!Array.isArray(records)||records.length!==project.chapterIds.length)throw Error('Add at least one available structured chapter.');
 const content=[],sources=[],provenance=[],registry=defaultLinkedStyles(),blockIds=new Map(),chapterTargets=new Map();let first=null;
 for(const [index,record] of records.entries()){
  validateSyncDocument(record,true);
  if(record.id!==project.chapterIds[index]||record.trashed||!record.rich)throw Error('Manuscript chapter is unavailable or not structured: '+project.chapterIds[index]);
  chapterTargets.set(record.id,academicIndex(record.rich.content));
 }
 for(const [index,record] of records.entries()){
  validateSyncDocument(record,true);
  if(record.id!==project.chapterIds[index]||record.trashed||!record.rich)throw Error('Manuscript chapter is unavailable or not structured: '+project.chapterIds[index]);
  const rich=record.rich,layout=rich.layout??DEFAULT_LAYOUT,page={...(rich.page??PAGE_DEFAULTS),mode:'pages'};
  if(!first)first={layout,page};else content.push({type:'officeSectionBreak',attrs:{layout,page}});
  const identities=new Map();
  async function mapId(kind,old){const key=kind+':'+old;if(!identities.has(key))identities.set(key,await namespacedId(record.id,kind,old));return identities.get(key);}
  async function rewrite(node){
   if(node.type==='researchCatalog'){
    for(const source of node.attrs.sources){const id=await mapId('source',source.id);sources.push({...source,id,key:('ch'+(index+1)+'-'+source.key.slice(0,48)+'-'+id.slice(0,8))});}
    return null;
   }
   const out={...node};if(node.marks){out.marks=node.marks.filter(m=>m.type!=='officeCharacterStyle');if(!out.marks.length)delete out.marks;}
   if(node.attrs){
    const attrs={...node.attrs};delete attrs.officeStyleId;delete attrs.officeStyles;
    if(attrs.officeBlockStyleId){const kind=node.type==='table'?'table':'academic',key=index+':'+attrs.officeBlockStyleId;let id=blockIds.get(key);if(!id){id='chapter-style-'+blockIds.size;blockIds.set(key,id);registry.styles.push({id,name:'Chapter '+(index+1)+' '+kind+' style',kind,basedOn:null,properties:blockStylePreset(kind,attrs.officeBlockStyleId,rich.content.attrs.officeStyles)});}attrs.officeBlockStyleId=id;}
    if(node.type==='academicBlock'){
     attrs.id=await mapId('target',attrs.id);
     attrs.label='ch'+(index+1)+'-'+attrs.label.slice(0,43)+'-'+attrs.id.slice(0,8);
    }else if(node.type==='displayEquation'&&attrs.id!=null)attrs.id=await mapId('target',attrs.id);
    else if(node.type==='academicReference'){
     const targetDoc=attrs.targetDocumentId??record.id;
     if(!chapterTargets.get(targetDoc)?.has(attrs.targetId))throw Error('Unresolved manuscript reference: '+record.title+' → '+targetDoc+' / '+attrs.targetId);
     attrs.targetId=targetDoc===record.id?await mapId('target',attrs.targetId):await namespacedId(targetDoc,'target',attrs.targetId);
     delete attrs.targetDocumentId;
    }
    else if(node.type==='officeFootnote')attrs.id=await mapId('note',attrs.id);
    else if(node.type==='researchCitation')attrs.sourceId=await mapId('source',attrs.sourceId);
    if(Object.keys(attrs).length)out.attrs=attrs;else delete out.attrs;
   }
   if(node.content){out.content=[];for(const child of node.content){const next=await rewrite(child);if(next)out.content.push(next);}}
   return out;
  }
  for(const node of rich.content.content??[]){const result=await rewrite(node);if(result)content.push(result);}
  provenance.push({documentId:record.id,title:record.title,revision:record.revision,sha256:await recordFingerprint(record)});
 }
 if(sources.length)content.push({type:'researchCatalog',attrs:{sources}});
 const combined={version:blockIds.size?3:2,originalMarkdown:'',layout:first.layout,page:first.page,content:{type:'doc',...(blockIds.size?{attrs:{officeStyles:registry}}:{}),content}};
 // Explicit aggregate bounds use the existing validated document grammar. No
 // source is silently dropped if a large manuscript exceeds this profile.
 validateRich(combined,true);
 const result=exportTypstProject(combined,{title:project.title,author:project.author,abstract:project.abstract,template:project.template});
 result.warnings.push('Chapter boundaries start new page sections. Office linked styles are projected as concrete formatting; source documents remain unchanged.');
 result.manifest={kind:'thiepn-office-manuscript-publication',schemaVersion:1,projectId:project.id,projectRevision:project.revision,chapters:provenance};
 return result;
}

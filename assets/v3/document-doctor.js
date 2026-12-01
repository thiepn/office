// Deterministic inspection of the currently supported guest document profile.
// No auto-fixes, external calls or changes to canonical content.
import {validateRich} from '../rich-format.js';
import {academicIndex} from '../academic-format.js';
import {researchIndex} from '../research-format.js';
const normalizedDOI=value=>value.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').replace(/^doi:\s*/i,'').toLowerCase();
const normalizedISBN=value=>value.replace(/[^0-9X]/gi,'').toUpperCase();
export function inspectGuestDocument(rich){
 const issues=[];
 const report=(severity,code,message,path=null,details={})=>issues.push({severity,code,message,path,...details});
 try{validateRich(rich,true);}catch(e){report('error','invalid-document',e.message);return summarize(issues);}
 const targets=academicIndex(rich.content),research=researchIndex(rich.content),cited=new Set();
 let previousHeading=0;const doi=new Map(),isbn=new Map();
 function walk(node,path){
  const a=node.attrs??{};
  if(node.type==='academicReference'&&a.targetDocumentId)report('info','chapter-reference','Cross-chapter reference: verified during manuscript publication',path,{targetId:a.targetId,targetDocumentId:a.targetDocumentId});
  else if(node.type==='academicReference'&&!targets.has(a.targetId))report('error','missing-reference','Unresolved academic reference',path,{targetId:a.targetId});
  if(node.type==='researchCitation'){
   cited.add(a.sourceId);
   if(!research.sources.has(a.sourceId))report('error','missing-citation','Missing bibliography source',path,{sourceId:a.sourceId});
  }
  if(node.type==='heading'){
   if(a.level>previousHeading+1)report('warning','heading-level','Heading level skipped',path,{level:a.level,previousLevel:previousHeading});
   previousHeading=a.level;
  }
  if(node.type==='officeImage'&&!a.alt.trim())report('warning','image-alt','Image has no alternative text',path);
  if(node.type==='researchCatalog'){
   for(const source of a.sources){
    for(const [field,map,normalize] of [['doi',doi,normalizedDOI],['isbn',isbn,normalizedISBN]]){
     const key=source.fields[field]&&normalize(source.fields[field]);
     if(!key)continue;
     if(map.has(key))report('warning','duplicate-'+field,'Possible duplicate source ('+field.toUpperCase()+'): '+source.key,path,{sourceId:source.id,otherSourceId:map.get(key)});
     else map.set(key,source.id);
    }
   }
  }
  for(const [index,child] of (node.content??[]).entries())walk(child,[...path,index]);
 }
 walk(rich.content,[]);
 for(const source of research.sources.values())if(!cited.has(source.id))report('info','uncited-source','Uncited research source: '+source.key,null,{sourceId:source.id});
 return summarize(issues);
}
function summarize(issues){
 const order={error:0,warning:1,info:2};issues.sort((a,b)=>order[a.severity]-order[b.severity]);
 return {issues,errors:issues.filter(x=>x.severity==='error').length,warnings:issues.filter(x=>x.severity==='warning').length,information:issues.filter(x=>x.severity==='info').length};
}
// Positions are derived from the exact current editor tree, never persisted.
export function locateNodePath(root,path){
 if(!Array.isArray(path)||!path.length)return null;
 let node=root,pos=0;
 for(let depth=0;depth<path.length;depth++){
  const index=path[depth];
  if(!Number.isInteger(index)||index<0||index>=node.childCount)return null;
  if(depth)pos++;
  for(let i=0;i<index;i++)pos+=node.child(i).nodeSize;
  node=node.child(index);
 }
 return {node,pos};
}

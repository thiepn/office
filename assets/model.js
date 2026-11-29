import {validateRich,richText} from './rich-format.js';
export const LIMIT=200000, HISTORY=12;
export function validate(title,body){
 if(typeof title!=='string'||!title.trim()||title.length>120)throw new Error('Enter a title of 1–120 characters.');
 if(typeof body!=='string'||body.length>LIMIT)throw new Error('Document exceeds the 200,000-character limit.');
}
export function create(id,title='Untitled document',body='',now=new Date().toISOString(),rich,guest=false){
 validate(title,body);
 if(rich!==undefined){validateRich(rich,guest);if(rich.originalMarkdown!==body)throw new Error('Structured record must preserve its original Markdown.');}
 return {schemaVersion:1,id,title,body,createdAt:now,updatedAt:now,revision:0,history:[],trashed:false,...(rich?{rich}:{})};
}
export class Conflict extends Error {constructor(){super('This document changed in another tab. Your local edits have not been overwritten.');this.name='Conflict';}}
export function revise(doc,expected,patch,now=new Date().toISOString(),guest=false){
 if(!doc||doc.revision!==expected)throw new Conflict();
 const title=patch.title??doc.title,body=patch.body??doc.body,trashed=patch.trashed??doc.trashed;
 validate(title,body);
 const rich=patch.rich??doc.rich;
 if(rich){validateRich(rich,guest);if(doc.rich?.version===2&&rich.version!==2)throw Error('V2 document cannot be downgraded.');if(rich.originalMarkdown!==body||doc.rich&&doc.body!==body)throw new Error('Original Markdown is immutable in structured mode.');}
 if(title===doc.title&&body===doc.body&&trashed===doc.trashed&&JSON.stringify(rich)===JSON.stringify(doc.rich))return doc;
 return {...doc,title,body,trashed,...(rich?{rich}:{}),updatedAt:now,revision:doc.revision+1,history:[...doc.history,{revision:doc.revision,title:doc.title,body:doc.body,updatedAt:doc.updatedAt,trashed:doc.trashed,...(doc.rich?{rich:doc.rich}:{})}].slice(-HISTORY)};
}
export function selectDocuments(rows,{query='',sort='recent',trash=false}={}){
 const q=query.trim().toLocaleLowerCase();
 return rows.filter(d=>d.trashed===trash&&(!q||d.title.toLocaleLowerCase().includes(q)||d.body.toLocaleLowerCase().includes(q)||!!d.rich&&richText(d.rich.content).toLocaleLowerCase().includes(q))).sort((a,b)=>sort==='title'?a.title.localeCompare(b.title)||a.id.localeCompare(b.id):b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
}
export function filename(title){return (title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/[. ]+$/,'').trim().slice(0,80)||'document')+'.md';}

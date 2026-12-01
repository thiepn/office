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
export const DEFAULT_LIBRARY=Object.freeze({folder:'',starred:false});
export function validateLibrary(value){if(!value||typeof value!=='object'||Object.keys(value).sort().join('|')!=='folder|starred'||typeof value.starred!=='boolean'||typeof value.folder!=='string'||value.folder.length>100||/[\x00-\x1f\x7f]/.test(value.folder)||value.folder.split('/').some(x=>x==='.'||x==='..'))throw Error('Invalid document organization.');return value;}
export class Conflict extends Error {constructor(){super('This document changed in another tab. Your local edits have not been overwritten.');this.name='Conflict';}}
export function revise(doc,expected,patch,now=new Date().toISOString(),guest=false){
 if(!doc||doc.revision!==expected)throw new Conflict();
 const title=patch.title??doc.title,body=patch.body??doc.body,trashed=patch.trashed??doc.trashed;
 validate(title,body);
 const rich=patch.rich??doc.rich;
 const library=guest===true?patch.library??doc.library:undefined;if(library!==undefined)validateLibrary(library);
 if(rich){validateRich(rich,guest);if(doc.rich?.version>=2&&rich.version<doc.rich.version)throw Error('Structured document cannot be downgraded.');if(rich.originalMarkdown!==body||doc.rich&&doc.body!==body)throw new Error('Original Markdown is immutable in structured mode.');}
 if(title===doc.title&&body===doc.body&&trashed===doc.trashed&&JSON.stringify(rich)===JSON.stringify(doc.rich)&&JSON.stringify(library)===JSON.stringify(doc.library))return doc;
 return {...doc,title,body,trashed,...(rich?{rich}:{}),...(library?{library}:{}),updatedAt:now,revision:doc.revision+1,history:[...doc.history,{revision:doc.revision,title:doc.title,body:doc.body,updatedAt:doc.updatedAt,trashed:doc.trashed,...(doc.rich?{rich:doc.rich}:{}),...(doc.library?{library:doc.library}:{})}].slice(-HISTORY)};
}
export function selectDocuments(rows,{query='',sort='recent',trash=false,folder=null,starred=false}={}){
 const q=query.trim().toLocaleLowerCase();
 return rows.filter(d=>d.trashed===trash&&(!starred||d.library?.starred===true)&&(folder===null||(d.library?.folder??'')===folder)&&(!q||d.library?.folder.toLocaleLowerCase().includes(q)||d.title.toLocaleLowerCase().includes(q)||d.body.toLocaleLowerCase().includes(q)||!!d.rich&&richText(d.rich.content).toLocaleLowerCase().includes(q))).sort((a,b)=>sort==='title'?a.title.localeCompare(b.title)||a.id.localeCompare(b.id):sort==='created'?b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id):b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
}
export function filename(title){return (title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/[. ]+$/,'').trim().slice(0,80)||'document')+'.md';}

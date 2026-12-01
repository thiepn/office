import {documentId} from '../sync-contract.js';
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===ks.slice().sort().join('|');
const stamp=v=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v));
const plain=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
export function validateManuscript(p){
 if(!exact(p,['schemaVersion','id','title','author','abstract','template','chapterIds','revision','createdAt','updatedAt'])||p.schemaVersion!==1||!plain(p.title,120)||!p.title.trim()||!plain(p.author,200)||!plain(p.abstract,4000)||!['article','report','notes'].includes(p.template)||!Array.isArray(p.chapterIds)||p.chapterIds.length>32||new Set(p.chapterIds).size!==p.chapterIds.length||!Number.isSafeInteger(p.revision)||p.revision<0||!stamp(p.createdAt)||!stamp(p.updatedAt))throw Error('Invalid manuscript project.');
 documentId(p.id);for(const id of p.chapterIds)documentId(id);return p;
}
export function createManuscript(id,title,now=new Date().toISOString()){
 return validateManuscript({schemaVersion:1,id,title,author:'',abstract:'',template:'report',chapterIds:[],revision:0,createdAt:now,updatedAt:now});
}
export function reviseManuscript(project,patch,now=new Date().toISOString()){
 if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!['title','author','abstract','template','chapterIds'].includes(k)))throw Error('Invalid manuscript change.');
 return validateManuscript({...project,...patch,revision:project.revision+1,updatedAt:now});
}

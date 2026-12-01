// Native V3 persistence profile for the currently supported editor grammar.
// The V1/V2 projection is lossless; V3-specific editor nodes are not accepted yet.
import {packLegacyRecord,recoverLegacyRecord,recordFingerprint,canonicalJSON} from './legacy-bridge.js';
import {compileStyleRegistry,defaultStyleRegistry} from './styles.js';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const digest=/^[a-f0-9]{64}$/;
export function defaultNativeMetadata(){return {language:'und',tags:[]};}
export function validateNativeMetadata(m){
 if(!exact(m,['language','tags'])||typeof m.language!=='string'||!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(m.language)||!Array.isArray(m.tags)||m.tags.length>64||new Set(m.tags).size!==m.tags.length||m.tags.some(t=>typeof t!=='string'||!t.trim()||t.length>80||/[\x00-\x1f\x7f]/.test(t)))throw Error('Invalid document metadata.');
 return m;
}
export async function packNativeRecord(record,previous=null){
 const bridge=await packLegacyRecord(record),b=bridge.document,r=b.record,rich=r.rich;
 const styles=rich?.version===3?(rich.content.attrs?.officeStyles??defaultStyleRegistry()):(previous?.styles??defaultStyleRegistry()),metadata=previous?.metadata??defaultNativeMetadata();
 compileStyleRegistry(styles);validateNativeMetadata(metadata);
 const payload={schemaVersion:3,encoding:'office-native-3',id:r.id,revision:r.revision,title:r.title,createdAt:r.createdAt,updatedAt:r.updatedAt,trashed:r.trashed,originalMarkdown:r.body,profile:rich?'rich-v'+rich.version:'markdown',content:rich?.content??null,layout:rich?.layout??null,pageSetup:rich?.page??null,library:r.library??null,styles,metadata,assetRefs:b.assetRefs,sourceHash:b.sourceHash};
 const document={...payload,integrity:await recordFingerprint(payload)};
 const bundle={document,revisions:bridge.revisions,assets:bridge.assets};
 await recoverNativeRecord(bundle);
 return bundle;
}
export async function recoverNativeRecord(bundle){
 if(!exact(bundle,['document','revisions','assets']))throw Error('Invalid native bundle.');
 const d=bundle.document;
 if(!exact(d,['schemaVersion','encoding','id','revision','title','createdAt','updatedAt','trashed','originalMarkdown','profile','content','layout','pageSetup','library','styles','metadata','assetRefs','sourceHash','integrity'])||d.schemaVersion!==3||d.encoding!=='office-native-3'||!digest.test(d.integrity)||!digest.test(d.sourceHash)||!['markdown','rich-v1','rich-v2','rich-v3'].includes(d.profile))throw Error('Invalid native V3 record.');
 const {integrity,...payload}=d;
 if(await recordFingerprint(payload)!==integrity)throw Error('Native document checksum mismatch.');
 compileStyleRegistry(d.styles);validateNativeMetadata(d.metadata);
 if(d.profile==='markdown'&&(d.content!==null||d.layout!==null||d.pageSetup!==null)||d.profile==='rich-v1'&&d.pageSetup!==null||['rich-v2','rich-v3'].includes(d.profile)&&d.pageSetup===null)throw Error('Invalid native content profile.');
 if(d.profile==='rich-v3'&&canonicalJSON(d.styles)!==canonicalJSON(d.content?.attrs?.officeStyles??defaultStyleRegistry()))throw Error('Native style registry mismatch.');
 const record={schemaVersion:1,id:d.id,revision:d.revision,title:d.title,createdAt:d.createdAt,updatedAt:d.updatedAt,trashed:d.trashed,body:d.originalMarkdown,...(d.library!==null?{library:d.library}:{})};
 if(d.profile!=='markdown')record.rich={version:Number(d.profile.slice(-1)),originalMarkdown:d.originalMarkdown,content:d.content,...(d.layout!==null?{layout:d.layout}:{}),...(d.pageSetup!==null?{page:d.pageSetup}:{})};
 return recoverLegacyRecord({document:{schemaVersion:3,encoding:'office-legacy-bridge-1',id:d.id,revision:d.revision,sourceHash:d.sourceHash,record,assetRefs:d.assetRefs},revisions:bundle.revisions,assets:bundle.assets});
}
export function recoverPersistedRecord(bundle){
 if(bundle?.document?.encoding==='office-native-3')return recoverNativeRecord(bundle);
 return recoverLegacyRecord(bundle);
}

// Versioned structured document envelope; original source remains immutable.
import {validTypography,validateLayout,ALIGN,SPACING} from './authoring-format.js';
import {isEquation,validateEquation,equationRecovery,EQUATION_COUNT_LIMIT} from './equation-format.js';
import {academicIndex,validateAcademicAttrs,academicText} from './academic-format.js';
import {researchIndex,validateResearchAttrs,citationText,bibliographyText,sourceText} from './research-format.js';
import {validatePageSettings,validImage,validateV2Mark,validGuestTypography,validParagraphValue,validFootnote,footnoteIndex,validateSection,SECTION_LIMIT} from './page-format.js';
import {validateLinkedStyles,availableParagraphStyles,availableCharacterStyles,blockStylePreset} from './v3/paragraph-presets.js';
export const RICH_VERSION=1;
const nodes=new Set(['doc','paragraph','text','heading','blockquote','bulletList','orderedList','listItem','codeBlock','hardBreak','horizontalRule','table','tableRow','tableHeader','tableCell','inlineEquation','displayEquation','academicBlock','academicReference','researchCatalog','researchCitation']);
const marks=new Set(['bold','italic','code','strike','underline','link','typography']);
export function safeLink(value){
 if(typeof value!=='string'||value.length>2048||/[\s\x00-\x1f]/u.test(value))return false;
 try{const u=new URL(value);return ['https:','http:','mailto:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}
}
export function validateRich(rich,guest=false){
 const v3=guest===true&&rich?.version===3,v2=guest===true&&[2,3].includes(rich?.version);
 const linked=v3?rich.content?.attrs?.officeStyles:null;if(linked!==undefined&&linked!==null)validateLinkedStyles(linked);
 const linkedIds=new Set(linked?availableParagraphStyles(linked).map(s=>s.id):[]),characterIds=new Set(linked?availableCharacterStyles(linked).map(s=>s.id):[]);
 if(!rich||(!v2&&rich.version!==1)||typeof rich.originalMarkdown!=='string'||rich.originalMarkdown.length>200000||rich.content?.type!=='doc')throw new Error('Unsupported structured document format.');
 if(Object.keys(rich).some(k=>!['version','originalMarkdown','content','layout',...(v2?['page']:[])].includes(k)))throw new Error('Unknown structured envelope field.');
 if(rich.layout!==undefined)validateLayout(rich.layout);
 if(v2)validatePageSettings(rich.page);
 let count=0,text=0,equations=0,sections=0;
 function visit(n,depth,parent=null){
  if(!n||(!nodes.has(n.type)&&!(v2&&['officeImage','officePageBreak','officeFootnote','officeSectionBreak'].includes(n.type)))||depth>40||++count>30000||Object.keys(n).some(k=>!['type','attrs','marks','content','text'].includes(k)))throw new Error('Invalid structured document node.');
  if(v2&&n.type==='officeSectionBreak'){if(parent!=='doc'||n.text!==undefined||n.marks!==undefined||n.content!==undefined||++sections>SECTION_LIMIT)throw Error('Invalid section break or section limit exceeded.');validateSection(n.attrs);return;}
  if(v2&&n.type==='officeFootnote'){if(parent!=='paragraph'||n.text!==undefined||n.marks!==undefined||n.content!==undefined||!validFootnote(n.attrs))throw Error('Invalid footnote.');text+=n.attrs.text.length;return;}
  if(v2&&['officeImage','officePageBreak'].includes(n.type)){if(parent!=='doc'||n.text!==undefined||n.marks!==undefined||n.content!==undefined||(n.type==='officeImage'?!validImage(n.attrs):n.attrs&&Object.keys(n.attrs).length))throw Error('Invalid page break or embedded image.');return;}
  if(isEquation(n.type)){if(n.type==='inlineEquation'?!['paragraph','heading'].includes(parent):!['doc','blockquote','listItem','tableCell','tableHeader','academicBlock'].includes(parent))throw Error('Invalid equation placement.');validateEquation(n.type,n.attrs);if(++equations>EQUATION_COUNT_LIMIT||n.text!==undefined||n.marks!==undefined||n.content!==undefined)throw Error('Invalid equation node or equation limit exceeded.');text+=n.attrs.latex.length;return;}
  if(n.type==='researchCatalog'||n.type==='researchCitation'){validateResearchAttrs(n.type,n.attrs);if(n.content!==undefined||n.text!==undefined||n.marks!==undefined)throw Error('Invalid research node.');return;}
  if(n.type==='academicReference'){validateAcademicAttrs(n.type,n.attrs,{guestReference:v3});if(n.text!==undefined||n.marks!==undefined||n.content!==undefined)throw Error('Invalid reference node.');return;}
  if(n.type==='academicBlock'){validateAcademicAttrs(n.type,n.attrs);if(Object.hasOwn(n.attrs,'officeBlockStyleId')){if(!v3||!linked||typeof n.attrs.officeBlockStyleId!=='string')throw Error('Unsupported academic style reference.');blockStylePreset('academic',n.attrs.officeBlockStyleId,linked);}if(n.text!==undefined||n.marks!==undefined||!Array.isArray(n.content))throw Error('Invalid academic block.');for(const c of n.content)visit(c,depth+1,n.type);return;}
  if(n.attrs!==undefined){
   if(!n.attrs||typeof n.attrs!=='object'||Array.isArray(n.attrs))throw new Error('Invalid node attributes.');
   for(const [k,v] of Object.entries(n.attrs)){
    if(v3&&n.type==='doc'&&depth===0&&k==='officeStyles'&&v!==null&&v===linked)continue;
    if(v3&&n.type==='table'&&k==='officeBlockStyleId'&&typeof v==='string'&&linked){blockStylePreset('table',v,linked);continue;}
    if(v3&&['paragraph','heading'].includes(n.type)&&k==='officeStyleId'&&typeof v==='string'&&linked){if(!linkedIds.has(v))throw Error('Unknown paragraph preset.');continue;}
    if(['paragraph','heading'].includes(n.type)&&k==='officeAlign'&&(v===null||ALIGN.includes(v)))continue;
    if(['paragraph','heading'].includes(n.type)&&k==='officeSpacing'&&(v===null||SPACING.includes(v)))continue;
    if(v2&&['paragraph','heading'].includes(n.type)&&validParagraphValue(k,v))continue;
    if(n.type==='heading'&&k==='level'&&Number.isInteger(v)&&v>=1&&v<=(v2?6:3))continue;
    if(n.type==='orderedList'&&k==='start'&&Number.isInteger(v)&&v>=1&&v<=100000)continue;
    if(n.type==='orderedList'&&k==='type'&&v===null)continue;
    if(n.type==='codeBlock'&&k==='language'&&(v===null||typeof v==='string'&&/^[a-zA-Z0-9_+-]{0,40}$/.test(v)))continue;
    if(['tableCell','tableHeader'].includes(n.type)&&['colspan','rowspan'].includes(k)&&Number.isInteger(v)&&v>=1&&v<=100)continue;
    if(['tableCell','tableHeader'].includes(n.type)&&k==='colwidth'&&(v===null||Array.isArray(v)&&v.length<=100&&v.every(x=>Number.isInteger(x)&&x>=0&&x<=5000)))continue;
    if(['tableCell','tableHeader'].includes(n.type)&&k==='align'&&[null,'left','center','right'].includes(v))continue;
    throw new Error('Unsupported node attribute.');
   }
  }
  if(n.type==='text'){if(typeof n.text!=='string'||!n.text.length||n.content)throw new Error('Invalid text node.');text+=n.text.length;}
  else if(n.text!==undefined)throw new Error('Unexpected text.');
  if(n.marks!==undefined){
   if(!Array.isArray(n.marks)||n.type!=='text'||n.marks.length>(v3?11:v2?10:7))throw new Error('Invalid marks.');
   for(const m of n.marks){
    if(!m||(!marks.has(m.type)&&!(v2&&validateV2Mark(m))&&!(v3&&m.type==='officeCharacterStyle'))||Object.keys(m).some(k=>!['type','attrs'].includes(k)))throw new Error('Unsupported mark.');
    if(v3&&m.type==='officeCharacterStyle'){if(!m.attrs||Object.keys(m.attrs).join(',')!=='id'||!characterIds.has(m.attrs.id))throw Error('Unknown character style.');continue;}
    if(v2&&['highlight','subscript','superscript'].includes(m.type)){if(!validateV2Mark(m))throw Error('Invalid extended typography.');continue;}
    if(m.type==='link'){
     const a=m.attrs;if(!a||!safeLink(a.href)||Object.keys(a).some(k=>!['href','target','rel','class','title'].includes(k))||![undefined,null,'_blank'].includes(a.target)||![undefined,null,'noopener noreferrer','noopener noreferrer nofollow'].includes(a.rel)||![undefined,null].includes(a.class)||![undefined,null].includes(a.title))throw new Error('Unsafe link.');
    }else if(m.type==='typography'){if(!(v2?validGuestTypography(m.attrs):validTypography(m.attrs)))throw new Error('Invalid typography.');}else if(m.attrs&&Object.keys(m.attrs).length)throw new Error('Unsupported mark attributes.');
   }
  }
  if(n.content!==undefined){if(!Array.isArray(n.content))throw new Error('Invalid content.');for(const c of n.content)visit(c,depth+1,n.type);}
 }
 visit(rich.content,0);
 academicIndex(rich.content);researchIndex(rich.content);if(v2)footnoteIndex(rich.content);
 if(text>200000||JSON.stringify(rich).length>1000000)throw new Error('Structured document exceeds storage limit.');
 return rich;
}
export function richText(node){
 let targets;try{targets=academicIndex(node);}catch{targets=new Map();}
 let research;try{research=researchIndex(node);}catch{research={numbers:new Map(),sources:new Map(),ordered:[]};}
 function walk(n){if(isEquation(n.type))return equationRecovery(n);if(n.type==='officeImage')return '[Image: '+n.attrs.alt+']';if(n.type==='officePageBreak'||n.type==='officeSectionBreak')return '\n';if(n.type==='officeFootnote')return ' [Note: '+n.attrs.text+']';if(n.type==='text')return n.text;if(n.type==='academicReference')return academicText(n,targets);if(n.type==='researchCitation')return citationText(research,n.attrs.sourceId)+' {cite:'+n.attrs.sourceId+'}';if(n.type==='researchCatalog')return 'Bibliography '+bibliographyText(research)+' Source catalogue '+n.attrs.sources.map(sourceText).join(' ');const body=(n.content??[]).map(walk).join(n.type==='paragraph'||n.type==='heading'?'':' ');return n.type==='academicBlock'?academicText(n,targets)+' '+body:body;}
 return walk(node);
}

export function parseStructuredFile(text,guest=false){
 if(typeof text!=='string'||text.length>2000000)throw new Error('Structured file exceeds import limit.');
 let x;try{x=JSON.parse(text);}catch{throw new Error('Invalid structured JSON file.');}
 if(!x||x.kind!=='thiepn-office-structured'||typeof x.title!=='string'||!x.title.trim()||x.title.length>120||Object.keys(x).some(k=>!['kind','title','rich'].includes(k)))throw new Error('Invalid Office exchange document.');
 validateRich(x.rich,guest);return {title:x.title,rich:x.rich};
}

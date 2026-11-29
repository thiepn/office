import {FONTS,COLORS,validateLayout} from './authoring-format.js';
// Guest-only document format V2; no arbitrary HTML, CSS, URLs or executable image types.
export const PAGE_DEFAULTS=Object.freeze({header:'',footer:'',pageNumbers:false,mode:'pages'});
export const PAGE_LIMIT=1000;
export const IMAGE_LIMIT=320000;
export const HIGHLIGHTS=Object.freeze(['#fff2a6','#b7e4c7','#bde0fe','#ffc8dd','#e4c1f9']);
export function validatePageSettings(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join('|')!=='footer|header|mode|pageNumbers'||typeof p.pageNumbers!=='boolean'||!['pages','pageless'].includes(p.mode)||['header','footer'].some(k=>typeof p[k]!=='string'||p[k].length>160||/[\x00-\x1f\x7f]/.test(p[k])))throw Error('Invalid header, footer or page settings.');
 return p;
}
export function imageDimensions(bytes,mime){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let w=0,h=0;
 if(mime==='png'&&bytes.length>=33&&d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a&&d.getUint32(8)===13&&d.getUint32(12)===0x49484452){w=d.getUint32(16);h=d.getUint32(20);}
 else if(mime==='jpeg'&&bytes.length>4&&bytes[0]===255&&bytes[1]===216){
  let i=2;while(i+4<=bytes.length){if(bytes[i++]!==255)break;while(i<bytes.length&&bytes[i]===255)i++;const marker=bytes[i++];if(marker===217||marker===218||i+2>bytes.length)break;const size=d.getUint16(i);if(size<2||i+size>bytes.length)break;if([192,193,194].includes(marker)&&size>=8){h=d.getUint16(i+3);w=d.getUint16(i+5);break;}i+=size;}
 }
 if(!w||!h||w>6000||h>6000||w*h>12000000)throw Error('Unsupported or oversized raster image dimensions.');
 return {w,h};
}
export function imageBytes(src){const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);if(!m||m[2].length%4||src.length>IMAGE_LIMIT)throw Error('Invalid image data.');const binary=atob(m[2]),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));return {mime:m[1],bytes,...imageDimensions(bytes,m[1])};}
export function imageSource(bytes,mime){imageDimensions(bytes,mime);if(bytes.length>IMAGE_LIMIT*.75)throw Error('Embedded image exceeds Office limit.');let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return 'data:image/'+mime+';base64,'+btoa(binary);}
export function validImage(a){
 if(!a||typeof a!=='object'||Object.keys(a).sort().join('|')!=='alt|src|width'||typeof a.alt!=='string'||a.alt.length>200||/[\x00-\x1f]/.test(a.alt)||!Number.isInteger(a.width)||a.width<32||a.width>1600||typeof a.src!=='string'||a.src.length>IMAGE_LIMIT)return false;
 try{imageBytes(a.src);return true;}catch{return false;}
}
export function validateV2Mark(m){
 if(m.type==='highlight')return !!m.attrs&&Object.keys(m.attrs).join(',')==='color'&&HIGHLIGHTS.includes(m.attrs.color);
 return ['subscript','superscript'].includes(m.type)&&(!m.attrs||Object.keys(m.attrs).length===0);
}
export function pageHeight(p){return p.paper==='Letter'?(p.orientation==='landscape'?215.9:279.4):(p.orientation==='landscape'?210:297);}
export function toGuestV2(rich){return rich.version===2?rich:{...rich,version:2,page:{...PAGE_DEFAULTS}};}

export const V2_FONTS=Object.freeze({...FONTS,times:'"Times New Roman", serif',calibri:'Calibri, Arial, sans-serif',cambria:'Cambria, Georgia, serif',verdana:'Verdana, sans-serif',trebuchet:'"Trebuchet MS", sans-serif'});
export const V2_FONT_NAMES=Object.freeze({serif:'Georgia',sans:'Arial',mono:'Courier New',times:'Times New Roman',calibri:'Calibri',cambria:'Cambria',verdana:'Verdana',trebuchet:'Trebuchet MS'});
export const validPointSize=v=>Number.isFinite(v)&&v>=6&&v<=96&&Number.isInteger(v*2);
export const validColor=v=>typeof v==='string'&&(Object.hasOwn(COLORS,v)||/^#[0-9a-f]{6}$/.test(v));
export const colorCSS=v=>COLORS[v]??v;
export function validGuestTypography(a){return !!a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).every(k=>['font','size','color'].includes(k))&&(a.font==null||Object.hasOwn(V2_FONTS,a.font))&&(a.size==null||validPointSize(a.size))&&(a.color==null||validColor(a.color));}
export const PARAGRAPH_LIMITS=Object.freeze({officeIndent:180,officeRightIndent:180,officeFirstLine:72,officeBefore:72,officeAfter:72});
export function validParagraphValue(k,v){return Object.hasOwn(PARAGRAPH_LIMITS,k)&&(v===null||Number.isInteger(v)&&v<=(PARAGRAPH_LIMITS[k])&&v>=(k==='officeFirstLine'?-72:0));}

export const FOOTNOTE_LIMIT=256;
export function validFootnote(a){return !!a&&typeof a==='object'&&Object.keys(a).sort().join('|')==='id|text'&&typeof a.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(a.id)&&typeof a.text==='string'&&a.text.trim().length>0&&a.text.length<=2000&&!/[\x00-\x08\x0b-\x1f\x7f]/.test(a.text);}
export function footnoteIndex(root){const notes=new Map();function visit(n){if(n.type==='officeFootnote'){if(!validFootnote(n.attrs)||notes.has(n.attrs.id)||notes.size>=FOOTNOTE_LIMIT)throw Error('Invalid or duplicate footnote, or note limit exceeded.');notes.set(n.attrs.id,{...n.attrs,number:notes.size+1});}for(const c of n.content??[])visit(c);}visit(root);return notes;}

export const SECTION_LIMIT=32;
export function validateSection(a){
 if(!a||typeof a!=='object'||Object.keys(a).sort().join('|')!=='layout|page')throw Error('Invalid section settings.');
 validateLayout(a.layout);validatePageSettings(a.page);
 if(a.page.mode!=='pages')throw Error('Section settings require page mode.');
 return a;
}

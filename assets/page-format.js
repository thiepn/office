// Guest-only document format V2; no arbitrary HTML, CSS, URLs or executable image types.
export const PAGE_DEFAULTS=Object.freeze({header:'',footer:'',pageNumbers:false,mode:'pages'});
export const PAGE_LIMIT=1000;
export const IMAGE_LIMIT=320000;
export const HIGHLIGHTS=Object.freeze(['#fff2a6','#b7e4c7','#bde0fe','#ffc8dd','#e4c1f9']);
export function validatePageSettings(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join('|')!=='footer|header|mode|pageNumbers'||typeof p.pageNumbers!=='boolean'||!['pages','pageless'].includes(p.mode)||['header','footer'].some(k=>typeof p[k]!=='string'||p[k].length>160||/[\x00-\x1f\x7f]/.test(p[k])))throw Error('Invalid header, footer or page settings.');
 return p;
}
export function validImage(a){
 if(!a||typeof a!=='object'||Object.keys(a).sort().join('|')!=='alt|src|width'||typeof a.alt!=='string'||a.alt.length>200||/[\x00-\x1f]/.test(a.alt)||!Number.isInteger(a.width)||a.width<32||a.width>1600||typeof a.src!=='string'||a.src.length>IMAGE_LIMIT)return false;
 const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(a.src);
 return !!m&&m[2].length%4===0&&(m[1]==='png'?m[2].startsWith('iVBORw0KGgo'):m[2].startsWith('/9j/'));
}
export function validateV2Mark(m){
 if(m.type==='highlight')return !!m.attrs&&Object.keys(m.attrs).join(',')==='color'&&HIGHLIGHTS.includes(m.attrs.color);
 return ['subscript','superscript'].includes(m.type)&&(!m.attrs||Object.keys(m.attrs).length===0);
}
export function pageHeight(p){return p.paper==='Letter'?(p.orientation==='landscape'?215.9:279.4):(p.orientation==='landscape'?210:297);}
export function toGuestV2(rich){return rich.version===2?rich:{...rich,version:2,page:{...PAGE_DEFAULTS}};}

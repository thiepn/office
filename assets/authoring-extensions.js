import {Mark,Extension} from '@tiptap/core';
import {Plugin} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {blockStylePreset} from './v3/paragraph-presets.js';
import {FONTS,SIZES,COLORS,ALIGN,SPACING,validTypography} from './authoring-format.js';
import {V2_FONTS,validPointSize,validColor,colorCSS,validGuestTypography,PARAGRAPH_LIMITS,validParagraphValue} from './page-format.js';
// Render only trusted constant styles. Import uses schema-checked JSON, not HTML.
export const Typography=Mark.create({
 name:'typography',
 addAttributes(){return {font:{default:null},size:{default:null},color:{default:null}};},
 parseHTML(){return [{tag:'span[data-office-typography]',getAttrs:el=>{const a={font:el.dataset.officeFont||null,size:el.dataset.officeSize?Number(el.dataset.officeSize):null,color:el.dataset.officeColor||null};return validTypography(a)?a:false;}}];},
 renderHTML({mark}){const a=mark.attrs,attrs={'data-office-typography':''},styles=[];
  if(a.font&&Object.hasOwn(FONTS,a.font)){attrs['data-office-font']=a.font;styles.push('font-family:'+FONTS[a.font]);}
  if(SIZES.includes(a.size)){attrs['data-office-size']=String(a.size);styles.push('font-size:'+a.size+'pt');}
  if(a.color&&Object.hasOwn(COLORS,a.color)){attrs['data-office-color']=a.color;styles.push('color:'+COLORS[a.color]);}
  if(styles.length)attrs.style=styles.join(';');return ['span',attrs,0];
 }
});
export const ParagraphStyle=Extension.create({
 name:'officeParagraphStyle',
 addGlobalAttributes(){return [{types:['paragraph','heading'],attributes:{
  officeAlign:{default:null,parseHTML:el=>ALIGN.includes(el.dataset.officeAlign)?el.dataset.officeAlign:null,renderHTML:a=>ALIGN.includes(a.officeAlign)?{'data-office-align':a.officeAlign,style:'text-align:'+a.officeAlign}:{}},
  officeSpacing:{default:null,parseHTML:el=>SPACING.includes(Number(el.dataset.officeSpacing))?Number(el.dataset.officeSpacing):null,renderHTML:a=>SPACING.includes(a.officeSpacing)?{'data-office-spacing':String(a.officeSpacing),style:'line-height:'+a.officeSpacing}:{}}
 }}];}
});

export const GuestTypography=Typography.extend({
 parseHTML(){return [{tag:'span[data-office-typography]',getAttrs:el=>{const a={font:el.dataset.officeFont||null,size:el.dataset.officeSize?Number(el.dataset.officeSize):null,color:el.dataset.officeColor||null};return validGuestTypography(a)?a:false;}}];},
 renderHTML({mark}){const a=mark.attrs,attrs={'data-office-typography':''},styles=[];
  if(a.font&&Object.hasOwn(V2_FONTS,a.font)){attrs['data-office-font']=a.font;styles.push('font-family:'+V2_FONTS[a.font]);}
  if(validPointSize(a.size)){attrs['data-office-size']=String(a.size);styles.push('font-size:'+a.size+'pt');}
  if(validColor(a.color)){attrs['data-office-color']=a.color;styles.push('color:'+colorCSS(a.color));}
  if(styles.length)attrs.style=styles.join(';');return ['span',attrs,0];
 }
});
const cssKeys={officeIndent:'margin-left',officeRightIndent:'margin-right',officeFirstLine:'text-indent',officeBefore:'padding-top',officeAfter:'padding-bottom'};
export const GuestParagraph=Extension.create({
 name:'officeGuestParagraph',
 addGlobalAttributes(){return [{types:['paragraph','heading'],attributes:Object.fromEntries(Object.keys(PARAGRAPH_LIMITS).map(k=>[k,{
  default:null,parseHTML:el=>{const raw=el.getAttribute('data-'+k.toLowerCase()),v=raw===null?null:Number(raw);return validParagraphValue(k,v)?v:null;},
  renderHTML:a=>a[k]!==null&&validParagraphValue(k,a[k])?{['data-'+k.toLowerCase()]:String(a[k]),style:cssKeys[k]+':'+a[k]+'pt'}:{}
 }]))}];}
});

// Guest-only schema extension. No HTML import of linked style registries or IDs.
export const LinkedParagraphStyles=Extension.create({name:'officeLinkedParagraphStyles',addGlobalAttributes(){return [
 {types:['doc'],attributes:{officeStyles:{default:null,parseHTML:()=>null,renderHTML:()=>({})}}},
 {types:['paragraph','heading'],attributes:{officeStyleId:{default:null,parseHTML:()=>null,renderHTML:a=>typeof a.officeStyleId==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(a.officeStyleId)?{'data-office-style':a.officeStyleId}:{}}}}
 ];}});

 // Guest-only identity mark; visual properties remain concrete ordinary marks.
 export const LinkedCharacterStyle=Mark.create({
  name:'officeCharacterStyle',inclusive:true,excludes:'officeCharacterStyle',
  addAttributes(){return {id:{default:null}};},
  // Never reconstruct an identity from pasted arbitrary HTML.
  renderHTML({mark}){return ['span',{'data-office-character-style':mark.attrs.id},0];}
 });

 // Resolve only closed, validated properties. Decoration does not alter saved
 // document content, and the print surface clones the resolved appearance.
 export const LinkedBlockStyles=Extension.create({name:'officeLinkedBlockStyles',
  addGlobalAttributes(){return [{types:['table','academicBlock'],attributes:{officeBlockStyleId:{default:null,parseHTML:()=>null,renderHTML:()=>({})}}}];},
  addProseMirrorPlugins(){
   function render(doc){
    const registry=doc.attrs.officeStyles;if(!registry)return DecorationSet.empty;
    const decorations=[];
    doc.descendants((node,pos)=>{
     if(!node.attrs?.officeBlockStyleId)return;
     const kind=node.type.name==='table'?'table':'academic';let p;try{p=blockStylePreset(kind,node.attrs.officeBlockStyleId,registry);}catch{return;}
     const styles=[];
     if(p.font)styles.push('font-family:'+V2_FONTS[p.font]);
     if(p.sizePt)styles.push('font-size:'+p.sizePt+'pt');
     if(p.color)styles.push('color:'+p.color);
     if(p.background)styles.push('--office-block-fill:'+p.background);
     if(p.borderColor)styles.push('--office-block-stroke:'+p.borderColor);
     if(p.borderWidthPt!==undefined)styles.push('--office-block-width:'+p.borderWidthPt+'pt');
     if(p.cellPaddingPt!==undefined)styles.push('--office-block-padding:'+p.cellPaddingPt+'pt');
     decorations.push(Decoration.node(pos,pos+node.nodeSize,{'data-office-block-style':node.attrs.officeBlockStyleId,class:'office-linked-'+kind,style:styles.join(';')}));
    });
    return DecorationSet.create(doc,decorations);
   }
   return [new Plugin({state:{init:(_,state)=>render(state.doc),apply:(tr,old)=>tr.docChanged?render(tr.doc):old},props:{decorations(state){return this.getState(state);}}})];
  }
 });

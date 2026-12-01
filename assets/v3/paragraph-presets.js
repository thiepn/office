// Explicit compatible style application; preserves semantic heading types.
import {compileStyleRegistry,defaultStyleRegistry} from './styles.js';
import {validGuestTypography,validParagraphValue} from '../page-format.js';
import {SPACING,ALIGN} from '../authoring-format.js';
const registry=defaultStyleRegistry();
// The compatibility profile supports a closed spacing vocabulary.
registry.defaults.paragraph.lineHeight=1.25;
export const paragraphPresets=Object.freeze(registry.styles.filter(s=>s.kind==='paragraph').map(s=>Object.freeze({id:s.id,name:s.name})));
const compiled=compileStyleRegistry(registry);
export function paragraphPreset(id){
 const spec=paragraphPresets.find(s=>s.id===id);if(!spec)throw Error('Unknown paragraph preset.');
 const resolved=compiled.resolve('paragraph',id);
 const typography={font:resolved.font,size:resolved.sizePt,color:resolved.color.toLowerCase()};
 const attrs={officeAlign:resolved.align,officeSpacing:resolved.lineHeight,officeBefore:resolved.beforePt??0,officeAfter:resolved.afterPt??0};
 if(!validGuestTypography(typography)||!ALIGN.includes(attrs.officeAlign)||!SPACING.includes(attrs.officeSpacing)||!validParagraphValue('officeBefore',attrs.officeBefore)||!validParagraphValue('officeAfter',attrs.officeAfter))throw Error('Preset cannot be represented in the current editor.');
 return {level:id==='body'?null:Number(id.slice(8)),typography,attrs,bold:resolved.bold===true};
}
export function applyParagraphPreset(state,id){
 const preset=paragraphPreset(id),{from,to,empty}=state.selection,targets=[];
 state.doc.descendants((node,pos)=>{
  if(!['paragraph','heading'].includes(node.type.name))return;
  const start=pos+1,end=pos+node.nodeSize-1;
  if(empty?from>=start&&from<=end:from<pos+node.nodeSize&&to>pos)targets.push({node,pos,start,end});
  return false;
 });
 if(!targets.length)throw Error('Select one or more paragraphs first.');
 const tr=state.tr,typography=state.schema.marks.typography,bold=state.schema.marks.bold;
 if(!typography||!bold)throw Error('Preset requires the structured guest editor.');
 for(const {node,pos,start,end} of targets){
  const type=preset.level?state.schema.nodes.heading:state.schema.nodes.paragraph;
  const attrs={...node.attrs,...preset.attrs,...(preset.level?{level:preset.level}:{})};
  if(!preset.level)delete attrs.level;
  // Changing paragraph type inside a restricted container may be invalid.
  // ProseMirror validation rejects the whole transaction before dispatch.
  tr.setNodeMarkup(pos,type,attrs);
  node.forEach((child,off)=>{if(!child.isText)return;const a=start+off,b=a+child.nodeSize;
   tr.removeMark(a,b,typography);tr.addMark(a,b,typography.create(preset.typography));
   if(preset.bold)tr.addMark(a,b,bold.create());else tr.removeMark(a,b,bold);
  });
  if(empty&&start===end){tr.addStoredMark(typography.create(preset.typography));if(preset.bold)tr.addStoredMark(bold.create());else tr.removeStoredMark(bold);}
 }
 tr.doc.check();return tr;
}

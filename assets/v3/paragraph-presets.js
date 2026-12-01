// Guest-only linked paragraph styles with a concrete compatible rendering.
import {compileStyleRegistry,defaultStyleRegistry} from './styles.js';
import {validGuestTypography,validParagraphValue,validPointSize} from '../page-format.js';
import {SPACING,ALIGN} from '../authoring-format.js';
export function defaultLinkedStyles(){
 const r=defaultStyleRegistry();r.defaults.paragraph.lineHeight=1.25;r.styles.push({id:'table-grid',name:'Grid table',kind:'table',basedOn:null,properties:{background:'#ffffff'}});return r;
}
export function availableParagraphStyles(registry=defaultLinkedStyles()){
 return registry.styles.filter(s=>s.kind==='paragraph').map(s=>({id:s.id,name:s.name}));
}
export const paragraphPresets=Object.freeze(availableParagraphStyles().map(Object.freeze));
export function paragraphPreset(id,registry=defaultLinkedStyles()){
 const spec=availableParagraphStyles(registry).find(s=>s.id===id);if(!spec)throw Error('Unknown paragraph preset.');
 const resolved=compileStyleRegistry(registry).resolve('paragraph',id);
 const typography={font:resolved.font,size:resolved.sizePt,color:resolved.color?.toLowerCase()};
 const attrs={officeAlign:resolved.align,officeSpacing:resolved.lineHeight,officeBefore:resolved.beforePt??0,officeAfter:resolved.afterPt??0,officeIndent:resolved.indentPt??0,officeRightIndent:resolved.rightIndentPt??0,officeFirstLine:resolved.firstLinePt??0};
 if(!typography.font||!typography.color||!validGuestTypography(typography)||!ALIGN.includes(attrs.officeAlign)||!SPACING.includes(attrs.officeSpacing)||Object.entries(attrs).some(([k,v])=>!['officeAlign','officeSpacing'].includes(k)&&!validParagraphValue(k,v)))throw Error('Preset cannot be represented in the current editor.');
 return {level:/^heading-[1-6]$/.test(id)?Number(id.slice(8)):null,typography,attrs,bold:resolved.bold===true,constraints:{keepWithNext:resolved.keepWithNext===true,keepTogether:resolved.keepTogether===true,widowLines:resolved.widowLines??2,orphanLines:resolved.orphanLines??2}};
}
export function validateLinkedStyles(registry){
 compileStyleRegistry(registry);
 for(const style of availableParagraphStyles(registry))paragraphPreset(style.id,registry);
 for(const style of availableCharacterStyles(registry))characterPreset(style.id,registry);
 return registry;
}
export function normalizeLinkedContent(node){
 const out={...node};
 if(node.attrs){
  const attrs={...node.attrs};
  if(attrs.officeStyleId==null)delete attrs.officeStyleId;
  if(attrs.officeStyles==null)delete attrs.officeStyles;
  if(attrs.officeBlockStyleId==null)delete attrs.officeBlockStyleId;
  if(node.type==='academicReference'&&attrs.targetDocumentId==null)delete attrs.targetDocumentId;
  if(Object.keys(attrs).length)out.attrs=attrs;else delete out.attrs;
 }
 if(node.content)out.content=node.content.map(normalizeLinkedContent);
 return out;
}
export function linkedStyles(state){return state.doc.attrs.officeStyles??defaultLinkedStyles();}
function changeTextMarks(tr,state,node,start,preset,prior=null){
 const typography=state.schema.marks.typography,bold=state.schema.marks.bold;
 if(!typography||!bold)throw Error('Style requires the structured guest editor.');
 node.forEach((child,off)=>{
  if(!child.isText||child.marks.some(m=>m.type.name==='officeCharacterStyle'))return;
  const a=start+off,b=a+child.nodeSize;
  const old=child.marks.find(m=>m.type===typography)?.attrs??{font:null,size:null,color:null};
  // Existing concrete direct overrides win when a linked style is redefined.
  const next=prior?Object.fromEntries(Object.keys(preset.typography).map(k=>[k,old[k]===prior.typography[k]?preset.typography[k]:old[k]??null])):preset.typography;
  tr.removeMark(a,b,typography);
  if(Object.values(next).some(v=>v!==null))tr.addMark(a,b,typography.create(next));
  const isBold=child.marks.some(m=>m.type===bold);
  const nextBold=prior&&isBold!==prior.bold?isBold:preset.bold;
  if(nextBold)tr.addMark(a,b,bold.create());else tr.removeMark(a,b,bold);
 });
}
export function applyParagraphPreset(state,id){
 const registry=linkedStyles(state),preset=paragraphPreset(id,registry),{from,to,empty}=state.selection,targets=[];
 state.doc.descendants((node,pos)=>{
  if(!['paragraph','heading'].includes(node.type.name))return;
  const start=pos+1,end=pos+node.nodeSize-1;
  if(empty?from>=start&&from<=end:from<pos+node.nodeSize&&to>pos)targets.push({node,pos,start,end});
  return false;
 });
 if(!targets.length)throw Error('Select one or more paragraphs first.');
 const tr=state.tr,typography=state.schema.marks.typography,bold=state.schema.marks.bold;
 tr.setDocAttribute('officeStyles',registry);
 for(const {node,pos,start,end} of targets){
  const type=preset.level?state.schema.nodes.heading:state.schema.nodes.paragraph;
  const attrs={...node.attrs,...preset.attrs,officeStyleId:id,...(preset.level?{level:preset.level}:{})};
  if(!preset.level)delete attrs.level;
  tr.setNodeMarkup(pos,type,attrs);
  changeTextMarks(tr,state,node,start,preset);
  if(empty&&start===end){tr.addStoredMark(typography.create(preset.typography));if(preset.bold)tr.addStoredMark(bold.create());else tr.removeStoredMark(bold);}
 }
 tr.doc.check();return tr;
}
export function changeStyleDefinition(state,id,properties,{name=null,create=false}={}){
 const previous=linkedStyles(state),next=JSON.parse(JSON.stringify(previous));
 let definition=next.styles.find(s=>s.id===id);
 if(create){
  if(definition)throw Error('Style identity already exists.');
  definition={id,name,kind:'paragraph',basedOn:'body',properties:{}};next.styles.push(definition);
 }
 if(!definition||definition.kind!=='paragraph')throw Error('Unknown paragraph style.');
 if(name!==null)definition.name=name;
 definition.properties={...definition.properties,...properties};
 validateLinkedStyles(next);
 const tr=state.tr.setDocAttribute('officeStyles',next);
 state.doc.descendants((node,pos)=>{
  if(!['paragraph','heading'].includes(node.type.name))return;
  const key=node.attrs.officeStyleId;if(!key)return false;
  const old=paragraphPreset(key,previous),value=paragraphPreset(key,next);
  if(JSON.stringify(old)===JSON.stringify(value))return false;
  const attrs={...node.attrs};
  for(const [k,v] of Object.entries(value.attrs))if(attrs[k]===old.attrs[k])attrs[k]=v;
  tr.setNodeMarkup(pos,undefined,attrs);
  changeTextMarks(tr,state,node,pos+1,value,old);
  return false;
 });
 tr.doc.check();return tr;
}

 // Character styles carry stable IDs, but concrete text marks are deliberately
 // retained for Word, PDF and compatible source projections.
 const characterKeys=['font','sizePt','color','bold','italic','underline','strike'];
 const flags=['bold','italic','underline','strike'];
 export function availableCharacterStyles(registry=defaultLinkedStyles()){
  return registry.styles.filter(s=>s.kind==='character').map(s=>({id:s.id,name:s.name}));
 }
 export function characterPreset(id,registry=defaultLinkedStyles()){
  if(!availableCharacterStyles(registry).some(s=>s.id===id))throw Error('Unknown character style.');
  const p=compileStyleRegistry(registry).resolve('character',id);
  if(Object.keys(p).some(k=>!characterKeys.includes(k))||!validGuestTypography({font:p.font??null,size:p.sizePt??null,color:p.color?.toLowerCase()??null})||p.sizePt!==undefined&&!validPointSize(p.sizePt))throw Error('Character style cannot be represented in the current editor.');
  return {...p,...(p.color?{color:p.color.toLowerCase()}:{})};
 }
 function applyCharacterRun(tr,state,node,from,to,p,prior=null){
  const schema=state.schema.marks,typography=schema.typography;
  const old=node.marks.find(m=>m.type===typography)?.attrs??{font:null,size:null,color:null},next={...old};
  for(const [key,prop] of [['font','font'],['size','sizePt'],['color','color']]){
   if(Object.hasOwn(p,prop)&&(!prior||!Object.hasOwn(prior,prop)||(old[key]??null)===prior[prop]))next[key]=p[prop];
  }
  tr.removeMark(from,to,typography);
  if(Object.values(next).some(v=>v!=null))tr.addMark(from,to,typography.create(next));
  for(const key of flags){
   if(!Object.hasOwn(p,key))continue;
   const value=node.marks.some(m=>m.type===schema[key]);
   if(prior&&Object.hasOwn(prior,key)&&prior[key]!==value)continue;
   if(p[key])tr.addMark(from,to,schema[key].create());else tr.removeMark(from,to,schema[key]);
  }
 }
 export function applyCharacterStyle(state,id){
  const {from,to,empty}=state.selection;
  if(empty)throw Error('Select text to apply a character style.');
  const registry=linkedStyles(state),p=characterPreset(id,registry),style=state.schema.marks.officeCharacterStyle,tr=state.tr;
  if(!style)throw Error('Character styles require the structured guest editor.');
  const runs=[];state.doc.nodesBetween(from,to,(n,pos,parent)=>{
   if(!n.isText||parent.type.name==='codeBlock'||n.marks.some(m=>m.type.name==='code'))return;
   const a=Math.max(from,pos),b=Math.min(to,pos+n.nodeSize);if(a<b)runs.push({n,a,b});
  });
  if(!runs.length)throw Error('Select ordinary editable text, not an equation or code block.');
  tr.setDocAttribute('officeStyles',registry);
  for(const {n,a,b} of runs){
   applyCharacterRun(tr,state,n,a,b,p);
   tr.removeMark(a,b,style);tr.addMark(a,b,style.create({id}));
  }
  tr.doc.check();return tr;
 }
 export function changeCharacterStyleDefinition(state,id,properties,{name=null,create=false}={}){
  const previous=linkedStyles(state),next=JSON.parse(JSON.stringify(previous));let definition=next.styles.find(s=>s.id===id);
  if(create){if(definition)throw Error('Style identity already exists.');definition={id,name,kind:'character',basedOn:null,properties:{}};next.styles.push(definition);}
  if(!definition||definition.kind!=='character')throw Error('Unknown character style.');
  if(name!==null)definition.name=name;
  definition.properties={...definition.properties,...properties};validateLinkedStyles(next);
  const tr=state.tr.setDocAttribute('officeStyles',next);
  state.doc.descendants((node,pos)=>{
   if(!node.isText)return;
   const key=node.marks.find(m=>m.type.name==='officeCharacterStyle')?.attrs.id;
   if(!key)return;
   const prior=characterPreset(key,previous),value=characterPreset(key,next);
   if(JSON.stringify(prior)!==JSON.stringify(value))applyCharacterRun(tr,state,node,pos,pos+node.nodeSize,value,prior);
  });
  tr.doc.check();return tr;
 }
 export function unlinkCharacterStyle(state){
  const {from,to,empty}=state.selection;
  if(empty)throw Error('Select the text to unlink.');
  return state.tr.removeMark(from,to,state.schema.marks.officeCharacterStyle);
 }

 // Linked table and academic styles are independent of text marks.
 export function availableBlockStyles(kind,registry=defaultLinkedStyles()){
  if(!['table','academic'].includes(kind))throw Error('Invalid block style kind.');
  return registry.styles.filter(s=>s.kind===kind).map(s=>({id:s.id,name:s.name}));
 }
 export function blockStylePreset(kind,id,registry=defaultLinkedStyles()){
  if(!availableBlockStyles(kind,registry).some(s=>s.id===id))throw Error('Unknown block style.');
  const p=compileStyleRegistry(registry).resolve(kind,id);
  const keys=['font','sizePt','color','background','borderColor','borderWidthPt',...(kind==='table'?['cellPaddingPt']:[])];
  if(Object.keys(p).some(k=>!keys.includes(k))||!validGuestTypography({font:p.font??null,size:p.sizePt??null,color:p.color?.toLowerCase()??null}))throw Error('Block style cannot be represented in the current editor.');
  return p;
 }
 export function currentStyledBlock(state,kind){
  const type=kind==='table'?'table':'academicBlock',s=state.selection;
  if(s.node?.type.name===type)return {pos:s.from,node:s.node};
  for(let d=s.$from.depth;d>0;d--)if(s.$from.node(d).type.name===type)return {pos:s.$from.before(d),node:s.$from.node(d)};
  return null;
 }
 export function applyBlockStyle(state,kind,id){
  const target=currentStyledBlock(state,kind);if(!target)throw Error('Place the cursor inside the '+kind+' block.');
  const registry=linkedStyles(state);if(id!==null)blockStylePreset(kind,id,registry);
  return state.tr.setDocAttribute('officeStyles',registry).setNodeMarkup(target.pos,undefined,{...target.node.attrs,officeBlockStyleId:id});
 }
 export function changeBlockStyleDefinition(state,kind,id,properties,{name=null,create=false}={}){
  const next=JSON.parse(JSON.stringify(linkedStyles(state)));let definition=next.styles.find(s=>s.id===id);
  if(create){if(definition)throw Error('Style identity already exists.');definition={id,name,kind,basedOn:null,properties:{}};next.styles.push(definition);}
  if(!definition||definition.kind!==kind)throw Error('Unknown block style.');
  if(name!==null)definition.name=name;
  definition.properties={...definition.properties,...properties};validateLinkedStyles(next);
  blockStylePreset(kind,id,next);
  // Validate inherited definitions actually used by blocks before committing.
  state.doc.descendants(n=>{if(n.attrs?.officeBlockStyleId)blockStylePreset(n.type.name==='table'?'table':'academic',n.attrs.officeBlockStyleId,next);});
  return state.tr.setDocAttribute('officeStyles',next);
 }

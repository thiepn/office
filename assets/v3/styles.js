// Semantic style model foundation. Values are bounded typed properties, not CSS strings.
const id=/^[a-z][a-z0-9-]{0,63}$/;
const kinds=['paragraph','character','academic','table'];
const fonts=['serif','sans','mono','times','calibri','cambria','verdana','trebuchet','libertinus-serif','libertinus-sans','noto-serif','noto-sans','noto-serif-cjk','noto-sans-cjk'];
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const oneOf=(...values)=>v=>values.includes(v);
const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const textProps={
 font:v=>fonts.includes(v),sizePt:v=>num(v,6,96),color,highlight:color,bold:v=>typeof v==='boolean',italic:v=>typeof v==='boolean',underline:v=>typeof v==='boolean',strike:v=>typeof v==='boolean',letterSpacingPt:v=>num(v,-2,10)
};
const paragraphProps={
 ...textProps,align:oneOf('left','right','center','justify'),lineHeight:v=>num(v,0.8,4),beforePt:v=>num(v,0,144),afterPt:v=>num(v,0,144),indentPt:v=>num(v,0,360),rightIndentPt:v=>num(v,0,360),firstLinePt:v=>num(v,-144,144),keepWithNext:v=>typeof v==='boolean',keepTogether:v=>typeof v==='boolean',widowLines:v=>Number.isInteger(v)&&num(v,1,6),orphanLines:v=>Number.isInteger(v)&&num(v,1,6)
};
const validators={character:textProps,paragraph:paragraphProps,academic:{...paragraphProps,background:color,borderColor:color,borderWidthPt:v=>num(v,0,12)},table:{...textProps,background:color,borderColor:color,borderWidthPt:v=>num(v,0,12),cellPaddingPt:v=>num(v,0,48)}};
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
function exact(o,keys){return plain(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');}
export function validateStyleProperties(kind,props){
 if(!Object.hasOwn(validators,kind)||!plain(props))throw Error('Invalid style properties.');
 for(const [key,value] of Object.entries(props)){
  if(!Object.hasOwn(validators[kind],key)||!validators[kind][key](value))throw Error('Invalid style property: '+key);
 }
 return props;
}
export function compileStyleRegistry(registry){
 if(!exact(registry,['version','defaults','styles'])||registry.version!==1||!exact(registry.defaults,kinds)||!Array.isArray(registry.styles)||registry.styles.length>256)throw Error('Invalid style registry.');
 for(const k of kinds)validateStyleProperties(k,registry.defaults[k]);
 const styles=new Map(),resolved=new Map(),visiting=new Set();
 for(const style of registry.styles){
  if(!exact(style,['id','name','kind','basedOn','properties'])||typeof style.id!=='string'||!id.test(style.id)||styles.has(style.id)||typeof style.name!=='string'||!style.name.trim()||style.name.length>80||/[\x00-\x1f\x7f]/.test(style.name)||!kinds.includes(style.kind)||!(style.basedOn===null||typeof style.basedOn==='string'&&id.test(style.basedOn)))throw Error('Invalid or duplicate named style.');
  validateStyleProperties(style.kind,style.properties);styles.set(style.id,style);
 }
 function resolve(key){
  if(resolved.has(key))return resolved.get(key);
  if(visiting.has(key))throw Error('Cyclic style inheritance.');
  const style=styles.get(key);if(!style)throw Error('Missing inherited style: '+key);
  visiting.add(key);
  let base=registry.defaults[style.kind];
  if(style.basedOn!==null){
   const parent=styles.get(style.basedOn);
   if(!parent||parent.kind!==style.kind)throw Error('Incompatible inherited style: '+style.basedOn);
   base=resolve(parent.id);
  }
  const value=Object.freeze({...base,...style.properties});
  resolved.set(key,value);visiting.delete(key);return value;
 }
 for(const key of styles.keys())resolve(key);
 return Object.freeze({
  resolve(kind,key=null,direct={}){
   validateStyleProperties(kind,direct);
   if(key!==null&&styles.get(key)?.kind!==kind)throw Error('Missing or incompatible style reference.');
   return {...(key===null?registry.defaults[kind]:resolved.get(key)),...direct};
  }
 });
}
export function defaultStyleRegistry(){
 return {version:1,defaults:{paragraph:{font:'serif',sizePt:12,color:'#202124',lineHeight:1.35,align:'left',afterPt:6,widowLines:2,orphanLines:2},character:{},academic:{font:'serif',sizePt:12},table:{font:'sans',sizePt:10,borderWidthPt:0.5,borderColor:'#d1d5db',cellPaddingPt:4}},styles:[
 {id:'body',name:'Body text',kind:'paragraph',basedOn:null,properties:{}},
 ...Array.from({length:6},(_,i)=>({id:'heading-'+(i+1),name:'Heading '+(i+1),kind:'paragraph',basedOn:'body',properties:{sizePt:[24,18,15,13,12,11][i],bold:true,beforePt:12,afterPt:6,keepWithNext:true}})),
 {id:'emphasis',name:'Emphasis',kind:'character',basedOn:null,properties:{italic:true}},
 {id:'theorem',name:'Theorem',kind:'academic',basedOn:null,properties:{borderColor:'#6485b6',borderWidthPt:1,background:'#f0f5fc'}}
 ]};
}

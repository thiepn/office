import {Extension,Mark,Node} from '@tiptap/core';
import {Plugin,PluginKey,NodeSelection} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {HIGHLIGHTS,validImage,pageHeight,PAGE_LIMIT,IMAGE_LIMIT,V2_FONT_NAMES,validPointSize,validFootnote} from './page-format.js';
import {pageWidth,DEFAULT_LAYOUT} from './authoring-format.js';

export const OfficeImage=Node.create({
 name:'officeImage',group:'block',atom:true,selectable:true,draggable:false,
 addAttributes(){return {src:{default:''},alt:{default:''},width:{default:320}};},
 parseHTML(){return [{tag:'img[data-office-image]',getAttrs:el=>{const a={src:el.getAttribute('src'),alt:el.getAttribute('alt')??'',width:Number(el.getAttribute('width'))};return validImage(a)?a:false;}}];},
 renderHTML({node}){return ['img',{'data-office-image':'',src:node.attrs.src,alt:node.attrs.alt,width:node.attrs.width,draggable:'false'}];}
});
export const OfficePageBreak=Node.create({
 name:'officePageBreak',group:'block',atom:true,selectable:true,
 parseHTML(){return [{tag:'div[data-office-page-break]'}];},
 renderHTML(){return ['div',{'data-office-page-break':'',role:'separator','aria-label':'Page break'},'Page break'];}
});
export const OfficeFootnote=Node.create({
 name:'officeFootnote',group:'inline',inline:true,atom:true,selectable:true,marks:'',
 addAttributes(){return {id:{default:''},text:{default:''}};},
 // Deliberately do not reconstruct an identity from arbitrary pasted HTML.
 renderHTML({node}){return ['span',{'data-office-footnote':node.attrs.id,'aria-label':'Footnote: '+node.attrs.text, title:node.attrs.text},'⁎'];},
 addNodeView(){return ({node,view})=>{const dom=view.dom.ownerDocument.createElement('span');dom.contentEditable='false';dom.className='office-footnote-ref';function render(n){dom.dataset.officeFootnote=n.attrs.id;dom.title=n.attrs.text;dom.setAttribute('aria-label','Footnote: '+n.attrs.text);dom.textContent='⁎';}render(node);return {dom,update(n){if(n.type.name!=='officeFootnote')return false;render(n);return true;},ignoreMutation(){return true;}};};}
});
export const Highlight=Mark.create({
 name:'highlight',addAttributes(){return {color:{default:HIGHLIGHTS[0]}};},
 parseHTML(){return [{tag:'mark',getAttrs:el=>({color:HIGHLIGHTS.includes(el.getAttribute('data-office-highlight'))?el.getAttribute('data-office-highlight'):HIGHLIGHTS[0]})}];},
 renderHTML({mark}){const color=HIGHLIGHTS.includes(mark.attrs.color)?mark.attrs.color:HIGHLIGHTS[0];return ['mark',{'data-office-highlight':color,style:'background-color:'+color},0];}
});
export const Subscript=Mark.create({name:'subscript',excludes:'superscript',parseHTML(){return [{tag:'sub'}];},renderHTML(){return ['sub',0];}});
export const Superscript=Mark.create({name:'superscript',excludes:'subscript',parseHTML(){return [{tag:'sup'}];},renderHTML(){return ['sup',0];}});

// Copy only known, inert formatting. Build a new detached DOM tree with no original attributes,
// network URLs (except validated links), scripts, style tags, active content or embedded images.
export function clipboardHTML(html,document,safeLink){
 const inert=document.createElement('template');inert.innerHTML=html;const out=document.createElement('div');
 const allowed=new Set(['p','div','span','br','b','strong','em','i','u','s','strike','del','sub','sup','mark','h1','h2','h3','h4','h5','h6','blockquote','ul','ol','li','table','thead','tbody','tr','td','th','a','code','pre','hr']);
 const skip=new Set(['script','style','iframe','object','embed','svg','math','img','video','audio','link','meta','input','textarea','form','template','noscript']);
 let count=0;
 function copy(n,parent,depth){
  if(depth>35||++count>20000)throw Error('Clipboard content exceeds safety limit.');
  if(n.nodeType===3){parent.append(document.createTextNode(n.nodeValue));return;}
  if(n.nodeType!==1)return;
  const tag=n.localName.toLowerCase();if(skip.has(tag))return;
  let target=parent;if(allowed.has(tag)){target=document.createElement(tag);if(tag==='a'){const href=n.getAttribute('href');if(safeLink(href))target.setAttribute('href',href);}
   if(tag==='td'||tag==='th')for(const k of ['colspan','rowspan']){const v=Number(n.getAttribute(k));if(Number.isInteger(v)&&v>1&&v<=12)target.setAttribute(k,String(v));}
   if(tag==='ol'){const v=Number(n.getAttribute('start'));if(Number.isInteger(v)&&v>=1&&v<=100000)target.setAttribute('start',String(v));}
   parent.append(target);
   // Normalize common Word/Docs inline formatting to validated semantic marks.
   if(n.style){
    const st=n.style,weight=st.fontWeight,color=st.color,font=Object.keys(V2_FONT_NAMES).find(k=>st.fontFamily.split(',')[0].trim().replace(/^['"]|['"]$/g,'').toLowerCase()===V2_FONT_NAMES[k].toLowerCase());
    const size=/^([\d.]+)(pt|px)$/.exec(st.fontSize),pt=size?Math.round(Number(size[1])*(size[2]==='px'?.75:1)*2)/2:null;
    const rgb=/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(color);
    const hex=rgb&&rgb.slice(1).every(x=>Number(x)<=255)?'#'+rgb.slice(1).map(x=>Number(x).toString(16).padStart(2,'0')).join(''):null;
    if(font||validPointSize(pt)||hex){const span=document.createElement('span');span.setAttribute('data-office-typography','');if(font)span.setAttribute('data-office-font',font);if(validPointSize(pt))span.setAttribute('data-office-size',String(pt));if(hex)span.setAttribute('data-office-color',hex);target.append(span);target=span;}
    for(const [condition,t] of [[weight==='bold'||Number(weight)>=600,'strong'],[st.fontStyle==='italic','em'],[(st.textDecorationLine||'').includes('underline'),'u'],[(st.textDecorationLine||'').includes('line-through'),'s'],[st.verticalAlign==='sub','sub'],[st.verticalAlign==='super','sup']])if(condition){const el=document.createElement(t);target.append(el);target=el;}
   }
  }
  for(const child of n.childNodes)copy(child,target,depth+1);
 }
 for(const n of inert.content.childNodes)copy(n,out,0);
 return out.innerHTML;
}

export async function rasterizeImage(file,document){
 if(!file||!['image/png','image/jpeg'].includes(file.type)||file.size>12000000)throw Error('Choose a PNG or JPEG image under 12 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error('Image dimensions exceed safety limit.');
  const canvas=document.createElement('canvas'),ratio=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight));
  canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  let src=canvas.toDataURL('image/jpeg',.84);
  for(const q of [.68,.48,.32]){if(src.length<=IMAGE_LIMIT)break;src=canvas.toDataURL('image/jpeg',q);}
  if(src.length>IMAGE_LIMIT)throw Error('Image remains too large after local compression.');
  const a={src,alt:file.name.slice(0,200).replace(/[\x00-\x1f]/g,''),width:Math.max(32,Math.min(520,canvas.width))};
  if(!validImage(a))throw Error('Invalid raster image.');
  return a;
 }finally{URL.revokeObjectURL(url);}
}
const key=new PluginKey('officePageLayout');
// A single editable ProseMirror document. Decoration widgets reserve real measured page gaps;
// they are derived display state, never persisted or inserted into the user's content.
export function pageLayoutExtension(settings,onReport){
 return Extension.create({name:'officePageLayout',addProseMirrorPlugins(){
  return [new Plugin({
   key,state:{init:()=>DecorationSet.empty,apply(tr,old){return tr.getMeta(key)??old.map(tr.mapping,tr.doc);}},
   props:{decorations:state=>key.getState(state)},
   view(view){
    let raf=0,destroyed=false,signature='',observed=new Set();
    const doc=view.dom.ownerDocument;
    const schedule=()=>{if(!destroyed&&!raf)raf=requestAnimationFrame(measure);};
    const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(schedule):null;
    const refreshTargets=()=>{
     if(!ro)return;const next=new Set([view.dom,...Array.from(view.dom.children).filter(x=>!x.hasAttribute('data-office-layout'))]);
     for(const el of observed)if(!next.has(el))ro.unobserve(el);
     for(const el of next)if(!observed.has(el))ro.observe(el);
     observed=next;
    };
    function measure(){
     raf=0;if(destroyed||view.composing)return;
     const {layout,page}=settings(),p=layout??DEFAULT_LAYOUT;
     const width=view.dom.clientWidth;
     if(!width)return;
     const mobile=width<pageWidth(p)*96/25.4-12;
     const paged=page.mode==='pages'&&!mobile;
     view.dom.classList.toggle('office-paged',paged);
     if(!paged){
      if(signature!=='continuous'){signature='continuous';view.dispatch(view.state.tr.setMeta(key,DecorationSet.empty).setMeta('addToHistory',false));}
      onReport({pages:0,oversize:0,mobile,paged:false});refreshTargets();return;
     }
     const mm=96/25.4,margin=p.margin*mm,capacity=pageHeight(p)*mm-2*margin;
     const list=[];let used=0,current=1,oversize=0;
     // Heights are independent of previously inserted widgets. Children use non-collapsing margins.
     const blocks=[];view.state.doc.forEach((node,pos)=>{const el=view.nodeDOM(pos);if(el?.nodeType===1){const box=el.getBoundingClientRect(),cs=getComputedStyle(el);blocks.push({node,pos,h:Math.max(0,box.height+parseFloat(cs.marginBottom||0)+parseFloat(cs.marginTop||0))});}});
     function label(text,cls){const el=doc.createElement('div');el.className=cls;el.textContent=text;return el;}
     function widget(pos,type,height,num){
      const h=Math.max(0,Math.round(height*10)/10),id=[pos,type,h,num,page.header,page.footer,page.pageNumbers].join('|');
      list.push({pos,id,type,make:()=>{
       const el=doc.createElement('div');el.dataset.officeLayout=type;el.contentEditable='false';el.setAttribute('aria-hidden','true');el.className='office-layout-widget office-layout-'+type;el.style.height=h+'px';
       if(type==='first'){el.append(label(page.header,'office-page-header'));}
       if(type==='gap'||type==='last'){
        const foot=label(page.footer,'office-page-footer');if(page.pageNumbers)foot.append(label(String(num),'office-page-number'));el.append(foot);
        if(type==='gap'){const gap=label('','office-page-gap');el.append(gap,label(page.header,'office-page-header'));}
       }return el;
      }});
     }
     widget(0,'first',margin,1);
     for(let i=0;i<blocks.length;i++){
      const b=blocks[i];if(b.node.type.name==='officePageBreak'){if(current<PAGE_LIMIT){widget(b.pos+b.node.nodeSize,'gap',Math.max(0,capacity-used)+2*margin+22,current);current++;used=0;}continue;}
      const next=blocks[i+1],keep=b.node.type.name==='heading'&&next&&next.node.type.name!=='officePageBreak'?Math.min(next.h,capacity):0;
      if(b.h>capacity)oversize++;
      if(current<PAGE_LIMIT&&(used>0&&used+b.h+keep>capacity)){
       widget(b.pos,'gap',Math.max(0,capacity-used)+2*margin+22,current);current++;used=0;
      }
      used+=b.h;
     }
     widget(view.state.doc.content.size,'last',Math.max(0,capacity-used)+margin,current);
     const nextSig=JSON.stringify(list.map(x=>x.id));
     if(signature!==nextSig){signature=nextSig;view.dispatch(view.state.tr.setMeta(key,DecorationSet.create(view.state.doc,list.map(x=>Decoration.widget(x.pos,x.make,{side:x.type==='last'?1:-1,key:x.id,ignoreSelection:true})))).setMeta('addToHistory',false));}
     onReport({pages:current,oversize,mobile:false,paged:true});refreshTargets();
    }
    ro?.observe(view.dom);window.addEventListener('resize',schedule);view.dom.addEventListener('compositionend',schedule);schedule();
    return {update(){schedule();},destroy(){destroyed=true;if(raf)cancelAnimationFrame(raf);ro?.disconnect();window.removeEventListener('resize',schedule);view.dom.removeEventListener('compositionend',schedule);}};
   }
  })];
 }});
}

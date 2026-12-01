import {Extension,Mark,Node} from '@tiptap/core';
import {Plugin,PluginKey,NodeSelection} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {HIGHLIGHTS,validImage,pageHeight,PAGE_LIMIT,IMAGE_LIMIT,V2_FONT_NAMES,validPointSize,validFootnote,validateSection} from './page-format.js';
import {pageWidth,DEFAULT_LAYOUT} from './authoring-format.js';
import {planEditorParagraph,planEditorTable} from './v3/page-plan.js';
import {compileStyleRegistry} from './v3/styles.js';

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
export const OfficeSectionBreak=Node.create({
 name:'officeSectionBreak',group:'block',atom:true,selectable:true,
 addAttributes(){return {layout:{default:null},page:{default:null}};},
 renderHTML({node}){const a=validateSection(node.attrs);return ['div',{'data-office-section-break':'',role:'separator','aria-label':'Section break'},'Section break · '+a.layout.paper+' · '+a.layout.orientation+' · '+a.layout.margin+' mm'];}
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
const number=v=>Number.parseFloat(v)||0;
const GAP=22,EPS=1.5;
// DOM measurement is read-only. Layout decorations are hidden synchronously during
// measurement so a previous page gap cannot inflate the next measurement.
// View zoom is screen-only; pagination always works in unscaled document pixels.
function viewScale(el){const value=Number(getComputedStyle(el).getPropertyValue('--office-view-scale'));return Number.isFinite(value)&&value>0?value:1;}
function documentRect(rect,scale){return {top:rect.top/scale,height:rect.height/scale,width:rect.width/scale};}
function boxHeight(el){const r=documentRect(el.getBoundingClientRect(),viewScale(el)),c=getComputedStyle(el);return r.height+number(c.marginTop)+number(c.marginBottom);}
// Discover visual line starts in ordinary text paragraphs without splitting stored
// ProseMirror nodes. Binary search each text run's measured line transition.
function paragraphLines(view,node,pos,el){
 if(node.type.name!=='paragraph'||!node.childCount||node.content.size>50000||Array.from({length:node.childCount},(_,i)=>node.child(i)).some(n=>n.type.name!=='officeFootnote'&&(!n.isText||n.marks.some(m=>!['bold','italic','strike','underline','link','highlight','typography','officeCharacterStyle'].includes(m.type.name)))))return null;
 // Uniform explicit typography is common in linked styles. Mixed font-size
 // runs still take the conservative atomic fallback rather than guessing line metrics.
 const signatures=new Set();node.forEach(n=>{if(n.isText){const a=n.marks.find(m=>m.type.name==='typography')?.attrs??{};signatures.add(JSON.stringify([a.font??null,a.size??null]));}});if(signatures.size>1)return null;
 const doc=el.ownerDocument,walker=doc.createTreeWalker(el,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest('[data-office-layout],[data-office-footnote]')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
 const range=doc.createRange(),lines=[];let tn,budget=3500;
 const scale=viewScale(el),top=el.getBoundingClientRect().top/scale,cs=getComputedStyle(el),sample=el.querySelector('[data-office-typography]'),sampleStyle=sample?getComputedStyle(sample):cs,lineHeight=Math.max(number(cs.lineHeight)||number(cs.fontSize)*1.5,number(sampleStyle.lineHeight)||number(sampleStyle.fontSize)*1.5);
 function rectAt(t,i){range.setStart(t,i);range.setEnd(t,Math.min(t.length,i+1));return documentRect(range.getBoundingClientRect(),scale);}
 while((tn=walker.nextNode())){
  if(!tn.length)continue;let at=0;
  while(at<tn.length){
   if(--budget<0)return null;
   const r=rectAt(tn,at);if(!r.height||!Number.isFinite(r.top))return null;
   const y=r.top;const previous=lines.at(-1);
   if(!previous||Math.abs(y-previous.y)>Math.max(3,lineHeight*.4)){
    if(previous&&y<previous.y+lineHeight*.5)return null;
    lines.push({y,at:view.posAtDOM(tn,at,1)});
   }
   let lo=at+1,hi=tn.length;
   while(lo<hi){const mid=Math.floor((lo+hi)/2),rr=rectAt(tn,mid);if(rr.top>y+Math.max(3,lineHeight*.4))hi=mid;else lo=mid+1;}
   at=lo;
  }
 }
 if(lines.length<2)return null;
 // A superscript reference belongs to its measured visual line, not merely
 // the preceding text run. If it begins a line, include it in the split boundary.
 let ambiguous=false;node.forEach((child,off)=>{if(child.type.name!=='officeFootnote')return;const at=pos+1+off,dom=view.nodeDOM(at);if(!dom?.getBoundingClientRect){ambiguous=true;return;}const y=dom.getBoundingClientRect().top/scale;const closest=lines.reduce((best,l)=>Math.abs(l.y-y)<Math.abs(best.y-y)?l:best,lines[0]);if(Math.abs(closest.y-y)>lineHeight*.7){ambiguous=true;return;}closest.at=Math.min(closest.at,at);(closest.notes??=[]).push(child.attrs.id);});
 if(ambiguous||lines.some((x,i)=>i&&x.at<=lines[i-1].at))return null;
 // Measure actual visual row heights; include padding above and below exactly once.
 const total=boxHeight(el),marginTop=number(cs.marginTop);
 const cuts=[0,...lines.slice(1).map(x=>x.y-top+marginTop-Math.max(0,lines[0].y-top-number(cs.paddingTop))),total];
 if(cuts.some((x,i)=>i&&x<=cuts[i-1]+EPS))return null;
 return lines.map((x,i)=>({at:x.at,h:cuts[i+1]-cuts[i],notes:x.notes??[]}));
}
// Measure row groups; vertical merges may never be cut in half. Repeated header
// clones are display-only and are deliberately excluded from selection and storage.
function tableRows(view,node,pos,el){
 if(node.type.name!=='table'||!node.childCount)return null;
 const table=el.matches('table')?el:el.querySelector('table');if(!table)return null;
 const scale=viewScale(el),rows=[],tableRect=documentRect(table.getBoundingClientRect(),scale);
 let colCount=0,headerCount=0,header=true,spanUntil=0,groupStart=0,offset=0;
 node.forEach((row,off,i)=>{
  const at=pos+1+off,dom=view.nodeDOM(at);
  if(!dom||dom.nodeType!==1||dom.tagName!=='TR')return;
  let cols=0,allHeader=row.childCount>0;
  row.forEach(cell=>{cols+=cell.attrs.colspan??1;spanUntil=Math.max(spanUntil,i+(cell.attrs.rowspan??1));allHeader&&=cell.type.name==='tableHeader';});
  colCount=Math.max(colCount,cols);if(header&&allHeader)headerCount++;else header=false;
  const rect=documentRect(dom.getBoundingClientRect(),scale);rows.push({at,dom,top:rect.top,height:rect.height,groupEnd:i+1>=spanUntil});
 });
 if(rows.length!==node.childCount||!colCount||colCount>100||rows.some(r=>r.height<=0))return null;
 const rect=documentRect(el.getBoundingClientRect(),scale),cs=getComputedStyle(el);
 const total=boxHeight(el),cuts=[0,...rows.slice(1).map(r=>r.top-rect.top+number(cs.marginTop)),total];
 const groups=[];let from=0;
 for(let i=0;i<rows.length;i++)if(rows[i].groupEnd||i===rows.length-1){
  groups.push({at:rows[from].at,h:cuts[i+1]-cuts[from],first:from,last:i});from=i+1;
 }
 if(groups.some(g=>g.h<=0)||!groups.length)return null;
 // A header row is repeated only when its entire span is contained in the header.
 if(headerCount===rows.length||groups.some(g=>g.first<headerCount&&g.last>=headerCount))headerCount=0;
 const headers=rows.slice(0,headerCount),headerHeight=headers.reduce((h,r)=>h+r.height,0);
 return {groups,colCount,headers,headerHeight,tableWidth:tableRect.width,colWidths:Array.from(table.querySelectorAll('colgroup col')).map(c=>c.getBoundingClientRect().width/scale)};
}
function makeRepeatedHeader(doc,table){
 if(!table.headers.length)return null;
 const copy=doc.createElement('table');copy.className='office-repeat-header';copy.setAttribute('aria-hidden','true');copy.style.width=table.tableWidth+'px';
 if(table.colWidths.length){const cg=doc.createElement('colgroup');for(const width of table.colWidths){const c=doc.createElement('col');c.style.width=width+'px';cg.append(c);}copy.append(cg);}
 const body=doc.createElement('tbody');for(const r of table.headers){const row=r.dom.cloneNode(true);
  for(const x of row.querySelectorAll('[id],[contenteditable],[tabindex],[href]')){x.removeAttribute('id');x.removeAttribute('contenteditable');x.removeAttribute('tabindex');x.removeAttribute('href');}
  for(const x of row.querySelectorAll('[data-office-layout],.column-resize-handle'))x.remove();
  body.append(row);
 }copy.append(body);return copy;
}
// One editable document. Layout transactions never enter undo history or the
// serialized document. Reflow waits for typing/IME to settle.
export function pageLayoutExtension(settings,onReport){
 return Extension.create({name:'officePageLayout',addProseMirrorPlugins(){
  return [new Plugin({
   key,state:{init:()=>DecorationSet.empty,apply(tr,old){return tr.getMeta(key)??old.map(tr.mapping,tr.doc);}},
   props:{decorations:state=>key.getState(state)},
   view(view){
    let raf=0,timer=0,destroyed=false,signature='',observed=new Set(),lastDoc=view.state.doc,epoch=0,scopeSignature='',layoutSignature='';
    const doc=view.dom.ownerDocument;
    const schedule=()=>{if(!destroyed&&!raf&&!timer)raf=requestAnimationFrame(measure);};
    function settle(){if(raf)cancelAnimationFrame(raf);raf=0;clearTimeout(timer);timer=setTimeout(()=>{timer=0;schedule();},160);}
    const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(schedule):null;
    const refreshTargets=()=>{
     if(!ro)return;const next=new Set([view.dom,...Array.from(view.dom.children).filter(x=>!x.hasAttribute('data-office-layout'))]);
     for(const el of observed)if(!next.has(el))ro.unobserve(el);
     for(const el of next)if(!observed.has(el))ro.observe(el);
     observed=next;
    };
    function measure(){
     raf=0;if(destroyed||view.composing||timer)return;
     const config=settings(),{layout,page}=config,base=layout??DEFAULT_LAYOUT;let p=base,sectionPage=page;const width=view.dom.clientWidth;if(!width)return;
     layoutSignature=JSON.stringify(config);
     // Temporarily hiding or rebuilding noneditable page widgets can invalidate
     // the DOM range, especially in WebKit. Preserve only an already-focused
     // editor's current noncollapsed selection; never steal external focus.
     const retained=view.hasFocus()&&!view.state.selection.empty?view.state.selection:null;
     function restoreSelection(){
      if(!retained||!view.hasFocus()||!retained.eq(view.state.selection))return;
      const selection=doc.getSelection();
      // Never overwrite a valid native range: it may be one keyboard event
      // ahead of ProseMirror's asynchronous DOM selection synchronization.
      if(!selection||selection.isCollapsed||!view.dom.contains(selection.anchorNode)||!view.dom.contains(selection.focusNode))view.focus();
     }
     const scopes=[{layout:base,page}],scoped=[];let scope=0;view.state.doc.forEach((node,pos)=>{if(node.type.name==='officeSectionBreak'){const a=validateSection(node.attrs);scopes.push(a);scope++;}else scoped.push({node,pos,scope});});const mixed=scopes.length>1,maxWidth=Math.max(...scopes.map(x=>pageWidth(x.layout)));
     const mobile=width<maxWidth*96/25.4-12,paged=page.mode==='pages'&&!mobile;
     view.dom.classList.toggle('office-sections',mixed&&paged);
     const scopeDecorations=mixed?scoped.map(({node,pos,scope})=>{const p=scopes[scope].layout,content=pageWidth(p)-2*p.margin,a=node.attrs??{},indent=Number(a.officeIndent??0),right=Number(a.officeRightIndent??0);return Decoration.node(pos,pos+node.nodeSize,{'data-office-section':'s'+scope,style:'--office-section-width:'+pageWidth(p)+'mm;--office-section-margin:'+p.margin+'mm;--office-section-content:'+content+'mm;--office-section-left:'+indent+'pt;--office-section-right:'+right+'pt;'});}):[];
     const scopedKey=mixed?JSON.stringify(scoped.map(x=>[x.pos,x.node.nodeSize,x.scope,x.node.attrs?.officeIndent??0,x.node.attrs?.officeRightIndent??0]))+JSON.stringify(scopes):'';
     if(scopeSignature!==scopedKey){scopeSignature=scopedKey;signature='';view.dispatch(view.state.tr.setMeta(key,DecorationSet.create(view.state.doc,scopeDecorations)).setMeta('addToHistory',false));restoreSelection();schedule();return;}
     view.dom.classList.toggle('office-paged',paged);
     // A blank single paragraph must remain a normal editable DOM target.
     // WebKit can place the caret outside the paragraph when it is sandwiched
     // between noneditable page widgets. Paint the blank sheet with CSS
     // instead; switch to real pagination decorations when content is entered.
     const emptySheet=paged&&!mixed&&view.state.doc.childCount===1&&view.state.doc.firstChild.type.name==='paragraph'&&view.state.doc.firstChild.content.size===0;
     view.dom.classList.toggle('office-empty-sheet',emptySheet);
     if(emptySheet){
      view.dom.style.setProperty('--office-empty-sheet-height',pageHeight(base)+'mm');
      view.dom.dataset.officeEmptyHeader=page.header;
      view.dom.dataset.officeEmptyFooter=page.footer+(page.pageNumbers?(page.footer?' · 1':'1'):'');
      lastDoc=view.state.doc;
      if(signature!=='empty-sheet'){
       signature='empty-sheet';view.dispatch(view.state.tr.setMeta(key,DecorationSet.empty).setMeta('addToHistory',false));
      }
      onReport({pages:1,oversize:0,mobile:false,paged:true});refreshTargets();return;
     }
     view.dom.style.removeProperty('--office-empty-sheet-height');
     delete view.dom.dataset.officeEmptyHeader;delete view.dom.dataset.officeEmptyFooter;
     if(!paged){
      if(signature!=='continuous'){signature='continuous';view.dispatch(view.state.tr.setMeta(key,DecorationSet.create(view.state.doc,scopeDecorations)).setMeta('addToHistory',false));}
      restoreSelection();onReport({pages:0,oversize:0,mobile,paged:false});refreshTargets();return;
     }
     const mm=96/25.4;let margin=p.margin*mm,capacity=pageHeight(p)*mm-2*margin;
     const list=[];let used=0,current=1,oversize=0,splitLines=0,splitRows=0,noteHeight=0,pageNotes=[];
     // Number notes in canonical order, including nested paragraphs. Widgets are
     // read-only projections; editing and accessible navigation remain in Notes.
     const noteNumbers=new Map();view.state.doc.descendants(n=>{if(n.type.name==='officeFootnote')noteNumbers.set(n.attrs.id,noteNumbers.size+1);});
     function noteRow(n,inline=false){const el=doc.createElement(inline?'span':'div');el.dataset.officePageFootnote=n.id;el.style.cssText='display:block;box-sizing:border-box;font:9pt/1.3 Arial,sans-serif;color:#202124;white-space:pre-wrap;overflow-wrap:anywhere;padding:4px 0;border-top:1px solid #d9dce1;margin:0';el.textContent=n.number+(n.continued?' (continued). ':'. ')+n.text;return el;}
     function measureNotes(notes){if(!notes.length)return 0;const probe=doc.createElement('div');probe.style.cssText='position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:'+(pageWidth(p)-2*p.margin)+'mm';for(const n of notes)probe.append(noteRow(n));doc.body.append(probe);try{return probe.getBoundingClientRect().height;}finally{probe.remove();}}
     function finishPage(){return Math.max(0,capacity-used)+noteHeight;}
     function resetNotes(){pageNotes=[];noteHeight=0;}
     function label(text,cls,inline=false){const el=doc.createElement(inline?'span':'div');el.className=cls;el.textContent=text;return el;}
     function widget(pos,type,height,num,kind='block',table=null,nextScope=null){
      const before={layout:p,page:sectionPage},after=nextScope??before,marginBefore=before.layout.margin*mm,marginAfter=after.layout.margin*mm;
      const closingNotes=type==='first'?[]:pageNotes.slice();
      const h=Math.max(0,Math.round(height*10)/10),id=[pos,type,kind,h,num,JSON.stringify(before),JSON.stringify(after),table?.headers.length??0,table?.headerHeight??0,closingNotes.map(n=>[n.id,n.continued??false,n.text]).join(',')].join('|');
      list.push({pos,id,type,make:()=>{
       const inline=kind==='line',el=doc.createElement(inline?'span':'div');el.dataset.officeLayout=type;el.dataset.officeContinuation=kind;el.contentEditable='false';el.setAttribute('aria-hidden','true');el.className='office-layout-widget office-layout-'+type+' office-continuation-'+kind;el.style.height=h+'px';if(mixed){el.style.setProperty('--office-section-width',pageWidth(before.layout)+'mm');el.style.setProperty('--office-section-content',(pageWidth(before.layout)-2*before.layout.margin)+'mm');el.style.setProperty('--office-gap-margin',before.layout.margin+'mm');el.style.setProperty('--office-next-margin',after.layout.margin+'mm');}
       function sizedLabel(text,cls,scope){const item=label(text,cls,inline);if(mixed){item.style.left='50%';item.style.right='auto';item.style.transform='translateX(-50%)';item.style.width=(pageWidth(scope.layout)-2*scope.layout.margin)+'mm';}return item;}
       if(type==='first')el.append(sizedLabel(after.page.header,'office-page-header',after));
       if(type==='gap'||type==='last'){
        if(closingNotes.length){const notes=doc.createElement(inline?'span':'div');notes.className='office-page-footnotes';notes.style.cssText='position:absolute;display:block;box-sizing:border-box;left:50%;transform:translateX(-50%);width:'+(pageWidth(before.layout)-2*before.layout.margin)+'mm;bottom:'+(type==='gap'?marginBefore+marginAfter+GAP:marginBefore)+'px';for(const n of closingNotes)notes.append(noteRow(n,inline));el.append(notes);}
        const foot=sizedLabel(before.page.footer,'office-page-footer',before);if(type==='gap')foot.style.bottom=(marginAfter+36)+'px';if(before.page.pageNumbers)foot.append(label(String(num),'office-page-number',inline));el.append(foot);
        if(type==='gap'){const separator=label('','office-page-gap',inline);if(mixed){separator.style.left='50%';separator.style.right='auto';separator.style.transform='translateX(-50%)';separator.style.width=Math.max(pageWidth(before.layout),pageWidth(after.layout))+'mm';separator.style.bottom=marginAfter+'px';}el.append(separator,sizedLabel(after.page.header,'office-page-header',after));}
       }
       if(kind!=='row')return el;
       const row=doc.createElement('tr');row.dataset.officeLayout='row';row.className='office-layout-row';row.contentEditable='false';row.setAttribute('aria-hidden','true');
       const cell=doc.createElement('td');cell.colSpan=table.colCount;cell.append(el);const copy=makeRepeatedHeader(doc,table);if(copy)cell.append(copy);row.append(cell);return row;
      }});
     }
     function nextPage(at,kind='block',table=null){if(current>=PAGE_LIMIT)return false;widget(at,'gap',finishPage()+2*margin+GAP,current,kind,table);current++;resetNotes();used=kind==='row'?table.headerHeight:0;if(kind==='line')splitLines++;if(kind==='row')splitRows++;return true;}
     // A continuation is a display-only slice of a single canonical note.
     // Measure complete candidate rows, including their continuation label.
     function appendNote(n,h){pageNotes.push(n);noteHeight+=h;used+=h;}
     function placeNotes(notes,before,after,afterKind){
      for(const original of notes){
       let rest=original.text,continued=false;
       while(rest.length){
        const note={...original,text:rest,continued},full=measureNotes([note]);
        if(used+full<=capacity+EPS){appendNote(note,full);break;}
        const chars=Array.from(rest);let lo=0,hi=chars.length;
        while(lo<hi){const mid=Math.ceil((lo+hi)/2),candidate={...note,text:chars.slice(0,mid).join('')};
         if(used+measureNotes([candidate])<=capacity+EPS)lo=mid;else hi=mid-1;
        }
        if(lo>0){const part={...note,text:chars.slice(0,lo).join('')};appendNote(part,measureNotes([part]));rest=chars.slice(lo).join('');continued=true;}
        if(!rest.length)break;
        if(!nextPage(after,afterKind)){const remaining={...note,text:rest,continued};appendNote(remaining,measureNotes([remaining]));oversize++;break;}
        // On an empty sheet even a single code point must fit; otherwise
        // retain all text and report overflow rather than loop indefinitely.
        if(used===0&&measureNotes([{...note,text:Array.from(rest)[0],continued}])>capacity+EPS){const remaining={...note,text:rest,continued};appendNote(remaining,measureNotes([remaining]));oversize++;break;}
       }
      }
     }
     function placeAtomicWithNotes(h,notes,before,after,kind='block',afterKind='block'){
      const reserve=measureNotes(notes),total=h+reserve;
      if(used>0&&used+total>capacity+EPS){
       // If the complete block cannot fit even on an empty page, reserve at
       // least the first visible part of its first note beside the reference.
       const first=notes[0],minimum=first?measureNotes([{...first,text:Array.from(first.text)[0]}]):0;
       if(total<=capacity+EPS||used+h+minimum>capacity+EPS)nextPage(before,kind);
      }
      if(used+h>capacity+EPS)oversize++;
      used+=h;placeNotes(notes,before,after,afterKind);
     }
     widget(0,'first',margin,1);
     const blocks=[];
     const styleRegistry=view.state.doc.attrs.officeStyles;let linked=null;try{if(styleRegistry)linked=compileStyleRegistry(styleRegistry);}catch{}
     view.dom.classList.add('office-measuring');
     try{
      view.state.doc.forEach((node,pos)=>{const el=view.nodeDOM(pos);if(el?.nodeType===1)blocks.push({node,pos,el,h:boxHeight(el)});});
      for(let i=0;i<blocks.length;i++){
       const b=blocks[i],type=b.node.type.name;
       if(type==='officeSectionBreak'){const a=validateSection(b.node.attrs);if(current<PAGE_LIMIT){widget(b.pos+b.node.nodeSize,'gap',finishPage()+margin+a.layout.margin*mm+GAP,current,'block',null,a);current++;resetNotes();p=a.layout;sectionPage=a.page;margin=p.margin*mm;capacity=pageHeight(p)*mm-2*margin;used=0;}else oversize++;continue;}
       if(type==='officePageBreak'){nextPage(b.pos+b.node.nodeSize);continue;}
       const attached=[];b.node.descendants(n=>{if(n.type.name==='officeFootnote')attached.push({...n.attrs,number:noteNumbers.get(n.attrs.id)});});
       const next=blocks[i+1];let constraints={};
       if(linked&&b.node.attrs?.officeStyleId)try{constraints=linked.resolve('paragraph',b.node.attrs.officeStyleId);}catch{}
       if(attached.length){
        const byId=new Map(attached.map(n=>[n.id,n]));
        const reserve=measureNotes(attached),lines=used+b.h+reserve>capacity+EPS?paragraphLines(view,b.node,b.pos,b.el):null;
        if(lines&&lines.flatMap(l=>l.notes).length===attached.length){
         const measured=lines.map(l=>({...l,notes:l.notes.map(id=>({id,height:measureNotes([byId.get(id)])}))}));
         let plan=null;try{plan=planEditorParagraph(measured,used,capacity,EPS,PAGE_LIMIT-current+1,{widowLines:constraints.widowLines??2,orphanLines:constraints.orphanLines??2,keepTogether:constraints.keepTogether===true});}catch{}
         if(plan&&!plan.diagnostics.length){
          for(let pi=0;pi<plan.pages.length;pi++){
           const planned=plan.pages[pi],fragment=planned.fragments[0];
           if(pi>0){const from=fragment?.from??0;nextPage(from===0?b.pos:lines[from].at,from===0?'block':'line');}
           if(fragment)for(const l of measured.slice(fragment.from,fragment.to)){
            used+=l.h;for(const n of l.notes)appendNote(byId.get(n.id),n.height);
           }
          }
         }else{
          // Oversize note(s) need continuation pages; keep each measured line
          // indivisible while preserving every note code point in order.
          for(let j=0;j<lines.length;j++){
           const l=lines[j],after=lines[j+1]?.at??b.pos+b.node.nodeSize;
           placeAtomicWithNotes(l.h,l.notes.map(id=>byId.get(id)),j?l.at:b.pos,after,j?'line':'block',j+1<lines.length?'line':'block');
          }
         }
        }else placeAtomicWithNotes(b.h,attached,b.pos,b.pos+b.node.nodeSize);
        continue;
       }
       const keepNext=constraints.keepWithNext??(type==='heading'),keep=keepNext&&next&&!['officePageBreak','officeSectionBreak'].includes(next.node.type.name)?Math.min(next.h,capacity):0;
       // When the pair fits on an empty page, keep the linked paragraph and
       // following block together before attempting line fragmentation.
       if(keepNext&&keep>0&&used>0&&b.h+keep<=capacity+EPS&&used+b.h+keep>capacity+EPS)nextPage(b.pos);
       if(type==='paragraph'&&used+b.h>capacity+EPS){
        const lines=paragraphLines(view,b.node,b.pos,b.el);
        if(lines){
         // The measured planner is authoritative for paragraph fragmentation.
         // Keep the existing renderer and native selection behavior. If the
         // configured page cap is reached, retain the bounded legacy fallback.
         let plan=null;try{plan=planEditorParagraph(lines,used,capacity,EPS,PAGE_LIMIT-current+1,{widowLines:constraints.widowLines??2,orphanLines:constraints.orphanLines??2,keepTogether:constraints.keepTogether===true});}catch{}
         if(plan){
          for(let pi=0;pi<plan.pages.length;pi++){
           const planned=plan.pages[pi],fragment=planned.fragments[0];
           if(pi>0){const from=fragment?.from??0;nextPage(from===0?b.pos:lines[from].at,from===0?'block':'line');}
           if(fragment)used+=lines.slice(fragment.from,fragment.to).reduce((sum,x)=>sum+x.h,0);
          }
          oversize+=plan.diagnostics.length;
          continue;
         }
         let from=0;
         while(from<lines.length){
          let end=from,h=0;
          while(end<lines.length&&used+h+lines[end].h<=capacity+EPS){h+=lines[end].h;end++;}
          if(end===lines.length){used+=h;break;}
          // Preserve two lines on either side where possible.
          if(end-from===1&&from===0&&used>0){if(nextPage(b.pos))continue;}
          if(end===from){if(used>0&&nextPage(from===0?b.pos:lines[from].at,from===0?'block':'line'))continue;oversize++;used+=lines[from].h;from++;continue;}
          if(lines.length-end===1&&end-from>2){end--;h-=lines[end].h;}
          used+=h;from=end;if(!nextPage(lines[from].at,'line')){oversize++;used+=lines.slice(from).reduce((n,x)=>n+x.h,0);break;}
         }
         continue;
        }
       }
       if(type==='table'&&used+b.h>capacity+EPS){
        const table=tableRows(view,b.node,b.pos,b.el);
        if(table){
         const {groups}=table;let index=0;
         // Keep the header and at least one body group together at table start.
         const firstBody=groups.findIndex(g=>g.first>=table.headers.length),minimum=groups.slice(0,Math.max(1,firstBody+1)).reduce((h,g)=>h+g.h,0);
         let plan=null;try{plan=planEditorTable(groups,table.headerHeight,firstBody,used,capacity,EPS,PAGE_LIMIT-current+1);}catch{}
         if(plan){
          for(let pi=0;pi<plan.pages.length;pi++){
           const planned=plan.pages[pi],fragment=planned.fragments[0];
           if(pi>0){const from=fragment?.from??0;nextPage(from===0?b.pos:groups[from].at,from===0?'block':'row',from===0?null:table);}
           if(fragment)used+=groups.slice(fragment.from,fragment.to).reduce((sum,g)=>sum+g.h,0);
          }
          oversize+=plan.diagnostics.length;
          continue;
         }
         if(used&&used+minimum>capacity+EPS)nextPage(b.pos);
         for(const g of groups){
          if(used+g.h>capacity+EPS&&used>0&&index>0&&g.first>=table.headers.length&&table.headerHeight+g.h<=capacity+EPS)nextPage(g.at,'row',table);
          if(g.h>capacity||used+g.h>capacity+EPS)oversize++;
          used+=g.h;index++;
         }
         continue;
        }
       }
       if(b.h>capacity+EPS)oversize++;
       if(used>0&&used+b.h+keep>capacity+EPS)nextPage(b.pos);
       used+=b.h;
      }
     }finally{view.dom.classList.remove('office-measuring');}
     widget(view.state.doc.content.size,'last',finishPage()+margin,current);
     // Include the document identity: same geometry after an edit must refresh header clones.
     const nextSig=JSON.stringify(list.map(x=>x.id));const changed=lastDoc!==view.state.doc;lastDoc=view.state.doc;if(changed)epoch++;
     if(signature!==nextSig||changed){
      signature=nextSig;view.dispatch(view.state.tr.setMeta(key,DecorationSet.create(view.state.doc,[...scopeDecorations,...list.map((x,i)=>Decoration.widget(x.pos,x.make,{side:x.type==='last'?1:-100000+i,key:x.id+':'+epoch+':'+i,ignoreSelection:true,marks:[]}))])).setMeta('addToHistory',false));
     }
     restoreSelection();onReport({pages:current,oversize,splitLines,splitRows,mobile:false,paged:true});refreshTargets();
    }
    ro?.observe(view.dom);window.addEventListener('resize',schedule);view.dom.addEventListener('compositionend',settle);schedule();
    return {update(v,previous){
     if(previous.doc!==v.state.doc)settle();
     // Selection-only transactions do not alter page geometry. The resize
     // observer handles genuine geometry changes, and settings changes
     // explicitly invalidate layout. Avoid hiding page widgets on every
     // Shift+Arrow keystroke, which can disrupt the native selection.
     else if(layoutSignature!==JSON.stringify(settings()))schedule();
    },destroy(){destroyed=true;clearTimeout(timer);if(raf)cancelAnimationFrame(raf);ro?.disconnect();window.removeEventListener('resize',schedule);view.dom.removeEventListener('compositionend',settle);}};
   }
  })];
 }});
}

export function createPrintSurface(source){
 const doc=source.ownerDocument,copy=source.cloneNode(true);
 copy.classList.remove('ProseMirror','tiptap','ProseMirror-focused','office-measuring','office-paged','office-sections');
 copy.classList.add('office-print-surface');
 for(const attr of ['contenteditable','role','tabindex','aria-label','aria-invalid','aria-multiline','spellcheck','translate','id'])copy.removeAttribute(attr);
 for(const el of copy.querySelectorAll('[data-office-layout],.column-resize-handle,.office-repeat-header,.ProseMirror-gapcursor'))el.remove();
 for(const el of copy.querySelectorAll('[contenteditable],[tabindex],[id]')){el.removeAttribute('contenteditable');el.removeAttribute('tabindex');el.removeAttribute('id');}
 for(const table of copy.querySelectorAll('table')){
  if(table.parentElement?.closest('table'))continue;
  const body=table.tBodies[0];if(!body)continue;
  const rows=Array.from(body.rows),head=[];
  for(const row of rows){if(!row.cells.length||Array.from(row.cells).some(c=>c.tagName!=='TH'))break;head.push(row);}
  // Never split a vertical merge between header and body.
  if(!head.length||head.length===rows.length||head.some((row,i)=>Array.from(row.cells).some(c=>i+c.rowSpan>head.length)))continue;
  const thead=table.createTHead();for(const row of head)thead.append(row);
 }
 return copy;
}

import {Editor,getSchema} from '@tiptap/core';
import {DOMParser as PMDOMParser} from '@tiptap/pm/model';
import {Selection,NodeSelection,TextSelection} from '@tiptap/pm/state';
import {PAGE_DEFAULTS,HIGHLIGHTS,validatePageSettings,validImage,V2_FONT_NAMES,validPointSize,validColor,validParagraphValue,colorCSS,validFootnote,footnoteIndex,validateSection} from './page-format.js';
import {OfficeImage,OfficePageBreak,OfficeSectionBreak,OfficeFootnote,Highlight,Subscript,Superscript,pageLayoutExtension,clipboardHTML,rasterizeImage,createPrintSurface} from './page-editor.js';
import {Typography,ParagraphStyle,GuestTypography,GuestParagraph} from './authoring-extensions.js';
import {FONTS,SIZES,COLORS,ALIGN,SPACING,DEFAULT_LAYOUT,validateLayout,pageWidth} from './authoring-format.js';
import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
import {sourceToJSON,jsonToSource} from './visual.js';
import {exportMarkdown} from './markdown-export.js';
import {safeLink,validateRich,richText} from './rich-format.js';
import {InlineEquation,DisplayEquation,selectedEquation,createEquationDialog} from './equation-extension.js';
import {equationSourceExport,equationInventory} from './equation-format.js';
import {AcademicIndex,AcademicBlock,AcademicReference,createAcademicDialog,currentAcademic,currentReference} from './academic-extension.js';
import {academicIndex,targetText} from './academic-format.js';
import {ResearchIndex,ResearchCatalog,ResearchCitation,createResearchDialog,researchSources,selectedCitation} from './research-extension.js';
import {createPublicationDialog} from './publication-dialog.js';

function officeExtensions(guest=false,layoutExtension=null){return [
   StarterKit.configure({heading:{levels:guest?[1,2,3,4,5,6]:[1,2,3]},trailingNode:false,link:{openOnClick:false,autolink:false,linkOnPaste:false,HTMLAttributes:{target:'_blank',rel:'noopener noreferrer'},isAllowedUri:(url,ctx)=>safeLink(url)&&ctx.defaultValidate(url)}}),
   TableKit.configure({table:{resizable:guest}}),
  ...(guest?[GuestTypography,ParagraphStyle,GuestParagraph]:[Typography,ParagraphStyle]),InlineEquation,DisplayEquation,AcademicBlock,AcademicReference,AcademicIndex,ResearchCatalog,ResearchCitation,ResearchIndex,...(guest?[OfficeImage,OfficePageBreak,OfficeSectionBreak,OfficeFootnote,Highlight,Subscript,Superscript,...(layoutExtension?[layoutExtension]:[])]:[])];}
export function validateStructuredImport(rich,guest=false){
 validateRich(rich,guest);const schema=getSchema(officeExtensions(guest&&rich.version===2));const node=schema.nodeFromJSON(rich.content);node.check();
 // Reject a payload that would lose any supplied node or mark attributes.
 function preserved(input,output){if(input.type!==output.type||input.text!==output.text)return false;for(const [k,v] of Object.entries(input.attrs??{}))if(JSON.stringify(v)!==JSON.stringify(output.attrs?.[k]))return false;for(const field of ['content','marks']){const x=input[field]??[],y=output[field]??[];if(x.length!==y.length)return false;if(field==='marks'){if(x.some(v=>!y.some(w=>preserved(v,w))))return false;}else if(x.some((v,i)=>!preserved(v,y[i])))return false;}return true;}
 if(!preserved(rich.content,node.toJSON()))throw new Error('Structured file does not round-trip through the editor schema.');
 return rich;
}
export function mountVisual({paper,body,label,onChange,onRecovery,onRichExport,initialRich,onPrintTitle,onEquationExport,onBibExport,onDocxExport,onTextExport,onOriginalExport,onHTMLExport,onMarkdownExport,modern=false}){
 const doc=paper.ownerDocument;
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',fn);return b;};
 const controls=el('div');controls.className='visual-mode';controls.setAttribute('role','group');controls.setAttribute('aria-label','Editing mode');
 const source=button('Markdown source',()=>leave()),visual=button(modern?'Visual editor':'Visual editor (beta)',()=>enter()),convert=button('Upgrade to structured document',()=>upgrade());
 controls.append(source,visual,convert);
 const note=el('p','Markdown remains the original document format. Visual compatibility mode does not convert records.');note.className='visual-note';note.setAttribute('aria-live','polite');
 const panel=el('section');panel.className='visual-panel';panel.hidden=true;panel.setAttribute('aria-label','Visual authoring');
 const tools=el('div');tools.className='visual-toolbar';tools.setAttribute('role','group');tools.setAttribute('aria-label','Visual formatting');
 const frame=el('div');frame.className='visual-page-frame';const host=el('div');frame.append(host);
 const recovery=button('Export visual recovery text',()=>onRecovery(editor?richText(editor.getJSON()):''));recovery.hidden=true;
 const structuredExport=button('Export structured JSON',()=>{if(rich)onRichExport(rich);});structuredExport.hidden=true;
 const ribbon=el('div');ribbon.className='office-ribbon';const typography=el('div');typography.className='authoring-controls';const pageSettings=el('div');pageSettings.className='authoring-controls';const outline=el('nav');outline.className='document-outline';outline.setAttribute('aria-label','Document outline');const outlineTitle=el('h2','Document outline');const outlineList=el('div');outline.append(outlineTitle,outlineList);const work=el('div');work.className='visual-work';work.append(outline,frame);ribbon.append(tools,typography,pageSettings);panel.append(ribbon,work,recovery);paper.prepend(controls,note,structuredExport);paper.append(panel);
 let active=false,blocked=false,editor=null,rich=initialRich??null,composing=false,selectionControls=[],layout=initialRich?.layout??null,page={...(initialRich?.page??PAGE_DEFAULTS)};
 const checkRich=value=>validateRich(value,modern);
 const snapshot=content=>({...rich,...(modern?{version:2,page:{...page}}:{}),content,...(layout?{layout}:{})});
 const noteList=el('section');noteList.className='office-footnote-list';noteList.hidden=true;noteList.setAttribute('aria-label','Document footnotes');if(modern)frame.append(noteList);
 let printSurface=null;
 function clearPrintSurface(){printSurface?.remove();printSurface=null;frame.classList.remove('office-has-print-surface');}
 function preparePrintSurface(){if(!modern||!active||!editor||blocked||composing)return;clearPrintSurface();printSurface=createPrintSurface(editor.view.dom);let section=0;const hasSections=editor.getJSON().content.some(n=>n.type==='officeSectionBreak');if(hasSections)for(const block of printSurface.children){if(block.hasAttribute('data-office-section-break'))section++;else block.dataset.officeSection='s'+section;}frame.insertBefore(printSurface,noteList);frame.classList.add('office-has-print-surface');}
 if(modern){window.addEventListener('beforeprint',preparePrintSurface);window.addEventListener('afterprint',clearPrintSurface);}
 const pageStatus=el('p');pageStatus.className='office-page-status';pageStatus.setAttribute('aria-live','off');
 const researchDialog=createResearchDialog(doc,panel,content=>checkRich(snapshot(content)),message=>{note.textContent=message;},onBibExport);
 const academicDialog=createAcademicDialog(doc,panel,content=>checkRich(snapshot(content)),message=>{note.textContent=message;});
 const equationDialog=createEquationDialog(doc,panel,message=>{note.textContent=message;},content=>checkRich(snapshot(content)));
 const equationExport=button('Export equation sources',()=>{if(rich&&onEquationExport)onEquationExport(equationSourceExport(rich.content));});tools.append(equationExport);
 const layoutStyle=el('style');layoutStyle.dataset.officePrint='';doc.head.append(layoutStyle);
 function applyLayout(){const p=layout??DEFAULT_LAYOUT;const sections=modern?(editor?.getJSON()??rich?.content)?.content?.filter(n=>n.type==='officeSectionBreak').map(n=>validateSection(n.attrs))??[]:[];frame.style.setProperty('--office-page-width',Math.max(pageWidth(p),...sections.map(x=>pageWidth(x.layout)))+'mm');frame.style.setProperty('--office-margin',p.margin+'mm');layoutStyle.textContent='@page { size: '+p.paper+' '+p.orientation+'; margin: '+p.margin+'mm;'+(modern&&page.mode==='pages'?' @top-left { content: '+JSON.stringify(page.header)+'; font-size:9pt; color:#555; } @bottom-left { content: '+JSON.stringify(page.footer)+'; font-size:9pt; color:#555; } '+(page.pageNumbers?'@bottom-right { content: counter(page); font-size:9pt; }':''):'')+' }';if(sections.length){const scopes=[{layout:p,page},...sections];layoutStyle.textContent+=scopes.map((a,i)=>'@page officeSection'+i+' { size: '+a.layout.paper+' '+a.layout.orientation+'; margin: '+a.layout.margin+'mm; @top-left { content: '+JSON.stringify(a.page.header)+'; font-size:9pt; } @bottom-left { content: '+JSON.stringify(a.page.footer)+'; font-size:9pt; } @bottom-right { content: '+(a.page.pageNumbers?'counter(page)':'none')+'; font-size:9pt; } } @media print { [data-office-section="s'+i+'"] { page: officeSection'+i+'; } }').join('\n');}if(modern)editor?.view.dispatch(editor.state.tr.setMeta('officeLayoutRefresh',true).setMeta('addToHistory',false));}
 function refreshFootnotes(){if(!modern||!editor)return;let nodes;try{nodes=footnoteIndex(editor.getJSON());}catch{return;}for(const ref of editor.view.dom.querySelectorAll('[data-office-footnote]')){const n=nodes.get(ref.dataset.officeFootnote);if(n){ref.textContent=String(n.number);ref.setAttribute('aria-label','Footnote '+n.number+': '+n.text);}}noteList.replaceChildren();noteList.hidden=nodes.size===0;if(!nodes.size)return;noteList.append(el('h2','Notes'),el('p','Word and LaTeX export use native footnotes. Browser PDF places these notes at the end of the document.'));const list=el('ol');for(const n of nodes.values()){const item=el('li'),text=el('span',n.text);const b=button('Edit',()=>editFootnote(n.id));b.setAttribute('aria-label','Edit footnote '+n.number);item.append(text,b);list.append(item);}noteList.append(list);}
 function refreshOutline(){outlineList.replaceChildren();if(!editor)return;editor.state.doc.descendants((n,pos)=>{if(n.type.name!=='heading')return;const b=button(n.textContent||'Untitled heading',()=>{editor.chain().focus().setTextSelection(pos+1).run();const dom=editor.view.nodeDOM(pos);if(dom?.nodeType===1)dom.scrollIntoView({block:'nearest'});});b.className='outline-heading';b.dataset.level=String(n.attrs.level);outlineList.append(b);});if(!outlineList.children.length)outlineList.append(el('p','Add headings to navigate your document.'));}

 function mode(v){active=v;body.hidden=v;label.hidden=v;body.readOnly=!!rich;panel.hidden=!v;source.setAttribute('aria-pressed',String(!v));visual.setAttribute('aria-pressed',String(v));convert.hidden=!!rich;structuredExport.hidden=!rich;typography.hidden=!rich;pageSettings.hidden=!rich;applyLayout();}
 function error(v,message){blocked=v;recovery.hidden=!v;note.textContent=message;editor?.view.dom.setAttribute('aria-invalid',String(v));}
 function refresh(){
  equationExport.hidden=!rich||!editor||!active||!equationInventory(rich.content).length;
  for(const item of selectionControls){item.b.hidden=item.richOnly&&!rich;item.b.disabled=!editor||!active||composing||!!item.can&&!item.can(editor);if(item.pressed)item.b.setAttribute('aria-pressed',String(!!editor&&item.pressed(editor)));}
  if(editor&&active){for(const {select,read} of styleInputs)select.value=String(read(editor)??'');}
 }
 function sync(){
  if(!active||!editor||composing)return;
  try{
   const content=editor.getJSON();editor.state.doc.check();
   if(rich){const next=snapshot(content);checkRich(next);const sectionChanged=JSON.stringify(rich.content.content.filter(n=>n.type==='officeSectionBreak'))!==JSON.stringify(next.content.content.filter(n=>n.type==='officeSectionBreak'));rich=next;if(sectionChanged)applyLayout();error(false,'Structured document · original Markdown is preserved.');onChange();}
   else{const next=jsonToSource(doc,content);error(false,'Visual mode · basic formatting is saved as Markdown.');if(body.value!==next){body.value=next;body.dispatchEvent(new Event('input',{bubbles:true}));}else onChange();}
  }catch(e){error(true,'Unsupported formatting. Unsaved visual edits are retained here. Export recovery text or correct the formatting.');onChange();}
  refresh();refreshOutline();refreshFootnotes();
 }
 function setup(content){
  editor?.destroy();editor=null;
  editor=new Editor({element:host,extensions:officeExtensions(modern,modern?pageLayoutExtension(()=>({layout,page}),r=>{const text=r.paged?r.pages+' page'+(r.pages===1?'':'s')+(r.oversize?' · '+r.oversize+' oversized block(s); split for reliable layout':''):r.mobile&&page.mode==='pages'?'Continuous view on small screens · page settings retained':'Continuous view';if(pageStatus.textContent!==text)pageStatus.textContent=text;}):null),content,enableContentCheck:true,editorProps:{
   attributes:{class:'visual-page',role:'textbox','aria-label':'Visual document','aria-multiline':'true',spellcheck:'true'},
   handlePaste(view,event){if(modern){const html=event.clipboardData?.getData('text/html');if(!html)return false;event.preventDefault();try{if(html.length>2000000)throw Error('Clipboard content too large.');const wrapper=doc.createElement('div');wrapper.innerHTML=clipboardHTML(html,doc,safeLink);const slice=PMDOMParser.fromSchema(view.state.schema).parseSlice(wrapper,{preserveWhitespace:true});const tr=view.state.tr.replaceSelection(slice);tr.doc.check();checkRich(snapshot(tr.doc.toJSON()));view.dispatch(tr.scrollIntoView());}catch(e){note.textContent='Rich paste rejected: '+e.message+' Use paste without formatting.';}return true;}event.preventDefault();const text=event.clipboardData?.getData('text/plain')??'';if(text)view.dispatch(view.state.tr.insertText(text));return true;},
   handleDrop(){return true;},
   handleKeyDown(view,event){if(!modern||view.composing||event.shiftKey||event.altKey||!(event.ctrlKey||event.metaKey)||!['Home','End'].includes(event.key))return false;event.preventDefault();const selection=event.key==='Home'?Selection.atStart(view.state.doc):Selection.atEnd(view.state.doc);view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());return true;},
   handleDOMEvents:{compositionstart(){composing=true;onChange();return false;},compositionend(){composing=false;queueMicrotask(sync);return false;}}
  },onUpdate:sync,onSelectionUpdate:refresh,onTransaction:refresh});
  editor.state.doc.check();
  if(rich)checkRich(modern?snapshot(editor.getJSON()):{...rich,content:editor.getJSON()});
 }
 function enter(){
  if(active)return;
  try{
   const content=rich?checkRich(rich).content:sourceToJSON(doc,body.value);
   setup(content);
   if(!rich&&jsonToSource(doc,editor.getJSON())!==body.value)throw new Error('Round trip mismatch');
   mode(true);error(false,rich?'Structured document · original Markdown is preserved.':'Visual mode · basic formatting is saved as Markdown.');refresh();refreshOutline();refreshFootnotes();editor.commands.focus('start');
  }catch(e){editor?.destroy();editor=null;mode(false);error(!!rich,rich?'Structured record cannot be opened safely. Original source is read-only; export structured JSON for recovery.':'This formatting is not supported in visual mode. Original Markdown remains unchanged.');if(!rich)body.focus();}
 }
 function leave(){
  if(!active)return;
  if(blocked&&!window.confirm('Discard only the unsupported visual edits and return to the last valid draft?'))return;
  editor?.destroy();editor=null;error(false,rich?'Original Markdown (read-only). Return to visual editor to edit the structured document.':'Markdown source · no formatting conversion is applied.');mode(false);onChange();body.focus();
 }
 function editFootnote(id){if(!modern||!editor||blocked||composing)return;let target=null;editor.state.doc.descendants((n,pos)=>{if(n.type.name==='officeFootnote'&&n.attrs.id===id)target={n,pos};});if(!target)return;const value=window.prompt('Footnote text',target.n.attrs.text);if(value===null)return;const attrs={id,text:value.trim()};try{if(!validFootnote(attrs))throw Error('Footnote text must contain 1–2000 characters.');const tr=editor.state.tr.setNodeMarkup(target.pos,undefined,attrs);checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);editor.commands.focus();}catch(e){note.textContent=e.message;}}
 function upgrade(){
  if(rich||blocked||composing)return;
  if(!active)enter();
  if(!active||blocked)return;
  if(!window.confirm('Upgrade this document to structured editing? The current Markdown remains permanently available as original source; future edits are stored as structured JSON. This is an explicit one-way format upgrade.'))return;
  try{const next={version:1,originalMarkdown:body.value,content:editor.getJSON()};validateRich(next);rich=next;mode(true);sync();}catch(e){note.textContent=e.message;}
 }
 function tool(text,fn,{pressed,can,richOnly=false}={}){
  const b=button(text,()=>{if(!active||!editor||composing)return;try{if(fn(editor)!==false)sync();}catch(e){note.textContent=e.message;}});b.addEventListener('mousedown',e=>e.preventDefault());tools.append(b);selectionControls.push({b,pressed,can,richOnly});
 }
 // Selection and undo history are ProseMirror transactions, not DOM commands.
 tool('Normal',e=>e.chain().focus().setParagraph().run(),{pressed:e=>e.isActive('paragraph')});
 for(let level=1;level<=(modern?6:3);level++)tool('Heading '+level,e=>e.chain().focus().toggleHeading({level}).run(),{pressed:e=>e.isActive('heading',{level})});
 for(const [name,cmd,mark,only] of [['Bold','toggleBold','bold',false],['Italic','toggleItalic','italic',false],['Underline','toggleUnderline','underline',true],['Strike','toggleStrike','strike',true],['Inline code','toggleCode','code',false],['Bullets','toggleBulletList','bulletList',false],['Numbered list','toggleOrderedList','orderedList',false],['Quote','toggleBlockquote','blockquote',false]]){
  tool(name,e=>e.chain().focus()[cmd]().run(),{pressed:e=>e.isActive(mark),richOnly:only});
 }
 tool('Indent list',e=>e.chain().focus().sinkListItem('listItem').run(),{richOnly:true,can:e=>e.can().sinkListItem('listItem')});
 tool('Outdent list',e=>e.chain().focus().liftListItem('listItem').run(),{richOnly:true,can:e=>e.can().liftListItem('listItem')});
 tool('Link',e=>{const url=window.prompt('HTTPS, HTTP or mailto link',e.getAttributes('link').href??'https://');if(url===null)return false;if(!safeLink(url)){note.textContent='Invalid or unsafe link.';return false;}e.chain().focus().extendMarkRange('link').setLink({href:url}).run();},{richOnly:true,pressed:e=>e.isActive('link')});
 tool('Remove link',e=>e.chain().focus().extendMarkRange('link').unsetLink().run(),{richOnly:true,can:e=>e.isActive('link')});
 tool('Insert inline equation',e=>{equationDialog.open(e,'inlineEquation');return false;},{richOnly:true});
 tool('Insert display equation',e=>{equationDialog.open(e,'displayEquation');return false;},{richOnly:true});
 tool('Edit selected equation',e=>{const selection=selectedEquation(e);if(selection)equationDialog.open(e,selection.node.type.name,selection);return false;},{richOnly:true,can:e=>!!selectedEquation(e)});
 tool('Insert academic block',e=>{academicDialog.open(e,'block');return false;},{richOnly:true});
 tool('Edit academic block',e=>{const t=currentAcademic(e);if(t)academicDialog.open(e,'block',t);return false;},{richOnly:true,can:e=>!!currentAcademic(e)});
 tool('Insert cross-reference',e=>{academicDialog.open(e,'reference');return false;},{richOnly:true,can:e=>academicIndex(e.getJSON()).size>0});
 tool('Edit cross-reference',e=>{const t=currentReference(e);if(t)academicDialog.open(e,'reference',t);return false;},{richOnly:true,can:e=>!!currentReference(e)});
 tool('Research sources',e=>{researchDialog.open(e,'manage');return false;},{richOnly:true});
 tool('Insert citation',e=>{researchDialog.open(e,'cite');return false;},{richOnly:true,can:e=>researchSources(e).length>0});
 tool('Edit citation',e=>{const t=selectedCitation(e);if(t)researchDialog.open(e,'cite',t);return false;},{richOnly:true,can:e=>!!selectedCitation(e)&&researchSources(e).length>0});
 tool('Insert table',e=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run(),{richOnly:true});
 for(const [name,cmd] of [['Add row','addRowAfter'],['Add column','addColumnAfter'],['Delete row','deleteRow'],['Delete column','deleteColumn'],['Delete table','deleteTable'],['Merge cells','mergeCells'],['Split cell','splitCell']])tool(name,e=>e.chain().focus()[cmd]().run(),{richOnly:true,can:e=>e.can()[cmd]()});
 tool('Undo',e=>e.chain().focus().undo().run(),{can:e=>e.can().undo()});
 tool('Redo',e=>e.chain().focus().redo().run(),{can:e=>e.can().redo()});
 const styleInputs=[];
 function choose(container,name,options,change,read){
  const wrap=el('label'),select=el('select');wrap.append(el('span',name),select);select.setAttribute('aria-label',name);
  for(const [v,t] of options){const opt=el('option',t);opt.value=String(v);select.append(opt);}
  select.addEventListener('change',()=>{if(!active||!editor||composing||!rich)return;change(select.value,editor);sync();});
  container.append(wrap);if(read)styleInputs.push({select,read});return select;
 }
 function setType(key,value,e){const attrs={...e.getAttributes('typography'),[key]:value};if(Object.values(attrs).every(x=>x==null))e.chain().focus().unsetMark('typography').run();else e.chain().focus().setMark('typography',attrs).run();}
 choose(typography,'Font family',[['','Default'],...(modern?Object.entries(V2_FONT_NAMES):[['serif','Serif'],['sans','Sans serif'],['mono','Monospace']])],(v,e)=>setType('font',v||null,e),e=>e.getAttributes('typography').font);
 choose(typography,'Font size',[['','Default'],...(modern?[6,7,8,9,10,11,12,13,14,15,16,18,20,22,24,26,28,30,32,36,40,48,54,60,72,84,96]:SIZES).map(n=>[n,n+' pt'])],(v,e)=>setType('size',v?Number(v):null,e),e=>e.getAttributes('typography').size);
 choose(typography,'Text color',[['','Default'],...Object.keys(COLORS).map(v=>[v,v[0].toUpperCase()+v.slice(1)])],(v,e)=>setType('color',v||null,e),e=>e.getAttributes('typography').color);
 function paragraphAttr(key,value,e){const type=e.isActive('heading')?'heading':'paragraph';e.chain().focus().updateAttributes(type,{[key]:value}).run();}
 choose(typography,'Alignment',[['','Default'],...ALIGN.map(x=>[x,x])],(v,e)=>paragraphAttr('officeAlign',v||null,e),e=>e.getAttributes(e.isActive('heading')?'heading':'paragraph').officeAlign);
 choose(typography,'Line spacing',[['','Default'],...SPACING.map(x=>[x,String(x)])],(v,e)=>paragraphAttr('officeSpacing',v?Number(v):null,e),e=>e.getAttributes(e.isActive('heading')?'heading':'paragraph').officeSpacing);
 function pageChange(key,value){layout=validateLayout({...DEFAULT_LAYOUT,...layout,[key]:value});applyLayout();}
 const paperSize=choose(pageSettings,'Paper size',[['A4','A4'],['Letter','US Letter']],v=>pageChange('paper',v));
 const orientation=choose(pageSettings,'Orientation',[['portrait','Portrait'],['landscape','Landscape']],v=>pageChange('orientation',v));
 const margins=choose(pageSettings,'Margins',[[12,'12 mm'],[20,'20 mm'],[25,'25 mm'],[30,'30 mm']],v=>pageChange('margin',Number(v)));
 paperSize.value=(layout??DEFAULT_LAYOUT).paper;orientation.value=(layout??DEFAULT_LAYOUT).orientation;margins.value=String((layout??DEFAULT_LAYOUT).margin);
 const publication=createPublicationDialog(doc,panel,()=>{if(!rich||!active||blocked||composing)throw Error('Finish editing the structured document before exporting.');return rich;},onPrintTitle);
 const publicationButton=button('Academic publication',()=>publication.open());pageSettings.append(publicationButton);
 const print=button('Print / Save PDF',()=>{if(!active||!editor||blocked||composing)return;if(modern&&footnoteIndex(editor.getJSON()).size&&!window.confirm('Browser PDF places footnotes in a Notes section at the end. Continue?'))return;const old=doc.title;doc.title=onPrintTitle?.()||old;doc.body.classList.add('office-printing');if(modern)preparePrintSurface();const clean=()=>{clearPrintSurface();doc.body.classList.remove('office-printing');doc.title=old;};window.addEventListener('afterprint',clean,{once:true});try{window.print();}catch{clean();}});pageSettings.append(print);
 tool('Toggle header row',e=>e.chain().focus().toggleHeaderRow().run(),{richOnly:true,can:e=>e.can().toggleHeaderRow()});
 tool('Toggle header column',e=>e.chain().focus().toggleHeaderColumn().run(),{richOnly:true,can:e=>e.can().toggleHeaderColumn()});
 if(modern){
  panel.classList.add('modern-authoring');controls.classList.add('modern-mode');panel.append(pageStatus);
  const primary=el('div');primary.className='modern-toolbar';
  const menuBar=el('div');menuBar.className='modern-menu-bar';
  const categories=new Map();
  function group(name){if(categories.has(name))return categories.get(name);const details=el('details');details.className='modern-menu';const summary=el('summary',name),items=el('div');items.className='modern-menu-items';details.append(summary,items);menuBar.append(details);categories.set(name,items);details.addEventListener('toggle',()=>{if(details.open)for(const other of menuBar.querySelectorAll('details'))if(other!==details)other.open=false;});return items;}
  const file=group('File'),edit=group('Edit'),insert=group('Insert'),format=group('Format'),table=group('Table'),refs=group('References'),view=group('View');
  file.append(structuredExport,print,publicationButton);const word=button('Download Word (.docx)',()=>{if(rich&&!blocked&&!composing)onDocxExport?.(rich);});const textFile=button('Download plain text',()=>{if(rich&&!blocked&&!composing)onTextExport?.(rich);});file.append(word,textFile,button('Download current Markdown',()=>{if(!rich||blocked||composing)return;try{const result=exportMarkdown(rich);if(result.warnings.length&&!window.confirm(result.warnings.join('\n')+'\nContinue with semantic Markdown export?'))return;onMarkdownExport?.(result.markdown);}catch(e){note.textContent=e.message;}}),button('Download original Markdown',()=>onOriginalExport?.()),button('Download HTML',()=>{if(!editor||blocked||composing)return;try{const root=doc.createElement('div');root.innerHTML=editor.getHTML();const warnings=root.querySelectorAll('[data-office-academic-reference],[data-office-citation],[data-office-bibliography]');if(warnings.length||root.querySelector('[data-office-equation],[data-office-academic-block],[data-office-footnote],[data-office-section-break]')){note.textContent='HTML export cannot preserve academic structures, equations or notes; use native Office, Word (supported content) or LaTeX.';return;}const title=el('span',onPrintTitle?.()||'Untitled').innerHTML;const css='body{max-width:800px;margin:2rem auto;padding:0 1rem;font:11pt/1.5 Arial,sans-serif;color:#202124} img{max-width:100%;height:auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:.4rem} [data-office-page-break]{break-after:page}';onHTMLExport?.('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;"><title>'+title+'</title><style>'+css+'</style></head><body>'+root.innerHTML+'</body></html>');}catch(e){note.textContent=e.message;}}));controls.classList.remove('modern-mode');controls.classList.add('modern-mode-switch');
  const outlineToggle=button('Toggle outline',()=>{outline.hidden=!outline.hidden;work.classList.toggle('outline-hidden',outline.hidden);outlineShortcut.setAttribute('aria-pressed',String(!outline.hidden));outlineToggle.setAttribute('aria-pressed',String(!outline.hidden));});view.append(outlineToggle);
  const outlineShortcut=button('Document outline',()=>outlineToggle.click());outlineShortcut.setAttribute('aria-label','Document outline');outlineShortcut.setAttribute('aria-pressed','true');outlineShortcut.title='Show or hide document outline';outlineToggle.setAttribute('aria-pressed','true');
  const displayMode=button('Pages / Pageless',()=>{if(!editor||blocked||composing)return;page={...page,mode:page.mode==='pages'?'pageless':'pages'};applyLayout();sync();});view.append(displayMode);
  const customColor=el('input');customColor.type='color';customColor.value='#202124';customColor.setAttribute('aria-label','Custom text color');const customColorLabel=el('label','Text color');customColorLabel.append(customColor);customColor.addEventListener('change',()=>{if(editor&&validColor(customColor.value)){setType('color',customColor.value,editor);sync();}});format.append(customColorLabel);
  const customSize=el('input');customSize.type='number';customSize.min=6;customSize.max=96;customSize.step=.5;customSize.value=11;customSize.setAttribute('aria-label','Custom font size');const customSizeLabel=el('label','Font size (pt)');customSizeLabel.append(customSize);customSize.addEventListener('change',()=>{const v=Number(customSize.value);if(editor&&validPointSize(v)){setType('size',v,editor);sync();}});format.append(customSizeLabel);
  const paragraphDialog=el('dialog');paragraphDialog.className='office-equation-dialog';paragraphDialog.setAttribute('aria-label','Paragraph layout');
  const fields=[['officeIndent','Left indent (pt)',0,180],['officeRightIndent','Right indent (pt)',0,180],['officeFirstLine','First-line / hanging indent (pt)',-72,72],['officeBefore','Space before (pt)',0,72],['officeAfter','Space after (pt)',0,72]].map(([key,name,min,max])=>{const input=el('input');input.type='number';input.min=min;input.max=max;input.step=1;input.setAttribute('aria-label',name);const label=el('label',name);label.append(input);paragraphDialog.append(label);return {key,input};});
  paragraphDialog.prepend(el('h2','Paragraph layout'));paragraphDialog.append(button('Apply paragraph layout',()=>{if(!editor||composing)return;const attrs={};for(const {key,input} of fields){const value=Number(input.value);if(!validParagraphValue(key,value)){note.textContent='Invalid paragraph measurement.';return;}attrs[key]=value;}const type=editor.isActive('heading')?'heading':'paragraph';editor.chain().focus().updateAttributes(type,attrs).run();sync();paragraphDialog.close();}),button('Cancel',()=>paragraphDialog.close()));panel.append(paragraphDialog);format.append(button('Indentation and paragraph spacing',()=>{if(!editor)return;const attrs=editor.getAttributes(editor.isActive('heading')?'heading':'paragraph');for(const {key,input} of fields)input.value=String(attrs[key]??0);paragraphDialog.showModal();}));
  const pageDialog=el('dialog');pageDialog.className='office-equation-dialog';pageDialog.setAttribute('aria-label','Headers and footers');const header=el('input'),footer=el('input'),numbers=el('input');header.maxLength=footer.maxLength=160;header.setAttribute('aria-label','Page header');footer.setAttribute('aria-label','Page footer');numbers.type='checkbox';numbers.setAttribute('aria-label','Show page numbers');const field=(label,input)=>{const wrap=el('label',label);wrap.append(input);return wrap;};const apply=button('Apply page settings',()=>{try{page=validatePageSettings({...page,header:header.value,footer:footer.value,pageNumbers:numbers.checked});applyLayout();sync();pageDialog.close();}catch(e){note.textContent=e.message;}});pageDialog.append(el('h2','Headers and footers'),field('Header',header),field('Footer',footer),field('Show page numbers',numbers),apply,button('Cancel',()=>pageDialog.close()));panel.append(pageDialog);file.append(button('Headers, footers and page numbers',()=>{header.value=page.header;footer.value=page.footer;numbers.checked=page.pageNumbers;pageDialog.showModal();}));
  function insertBlock(node){if(!editor||blocked||composing)return;try{const state=editor.state,$from=state.selection.$from,pos=$from.depth? $from.after(1):state.selection.to;const item=state.schema.nodeFromJSON(node);const tr=state.tr.insert(pos,item);if(pos+item.nodeSize===tr.doc.content.size)tr.insert(tr.doc.content.size,state.schema.nodes.paragraph.create());tr.doc.check();checkRich(snapshot(tr.doc.toJSON()));const after=pos+item.nodeSize;const next=tr.doc.nodeAt(after);tr.setSelection(next?.isTextblock?TextSelection.create(tr.doc,after+1):Selection.near(tr.doc.resolve(after),1));editor.view.dispatch(tr.scrollIntoView());editor.view.focus();}catch(e){note.textContent=e.message;}}
  const pageBreak=button('Page break after block',()=>insertBlock({type:'officePageBreak'}));pageBreak.addEventListener('mousedown',e=>e.preventDefault());insert.append(pageBreak);
  const sectionDialog=el('dialog');sectionDialog.className='office-equation-dialog';sectionDialog.setAttribute('aria-label','Section settings');const sectionPaper=el('select'),sectionOrientation=el('select'),sectionMargin=el('select'),sectionHeader=el('input'),sectionFooter=el('input'),sectionNumbers=el('input');sectionNumbers.type='checkbox';sectionHeader.maxLength=sectionFooter.maxLength=160;for(const [select,items] of [[sectionPaper,[['A4','A4'],['Letter','US Letter']]],[sectionOrientation,[['portrait','Portrait'],['landscape','Landscape']]],[sectionMargin,[[12,'12 mm'],[20,'20 mm'],[25,'25 mm'],[30,'30 mm']]]])for(const [v,t] of items){const o=el('option',t);o.value=String(v);select.append(o);}let editSection=null;function sectionField(label,input){input.setAttribute('aria-label',label);return field(label,input);}function openSection(edit){if(!editor||blocked||composing)return;let previous=null;const cursor=editor.state.selection.from;editor.state.doc.forEach((n,pos)=>{if(n.type.name==='officeSectionBreak'&&pos<=cursor)previous={node:n,pos};});if(edit&&!previous){note.textContent='The first section uses the regular File page settings.';return;}editSection=edit?previous:null;const a=previous?.node.attrs??{layout:layout??DEFAULT_LAYOUT,page};sectionPaper.value=a.layout.paper;sectionOrientation.value=a.layout.orientation;sectionMargin.value=String(a.layout.margin);sectionHeader.value=a.page.header;sectionFooter.value=a.page.footer;sectionNumbers.checked=a.page.pageNumbers;sectionDialog.showModal();}
  sectionDialog.append(el('h2','Section settings'),sectionField('Section paper size',sectionPaper),sectionField('Section orientation',sectionOrientation),sectionField('Section margins',sectionMargin),sectionField('Section header',sectionHeader),sectionField('Section footer',sectionFooter),sectionField('Section page numbers',sectionNumbers),button('Apply section',()=>{try{const attrs=validateSection({layout:{paper:sectionPaper.value,orientation:sectionOrientation.value,margin:Number(sectionMargin.value)},page:{header:sectionHeader.value,footer:sectionFooter.value,pageNumbers:sectionNumbers.checked,mode:'pages'}});if(editSection){const tr=editor.state.tr.setNodeMarkup(editSection.pos,undefined,attrs);checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);}else insertBlock({type:'officeSectionBreak',attrs});sectionDialog.close();editor.view.focus();}catch(e){note.textContent=e.message;}}),button('Cancel',()=>sectionDialog.close()));panel.append(sectionDialog);insert.append(button('Section break after block',()=>openSection(false)));file.append(button('Edit current section',()=>openSection(true)));
  insert.append(button('Insert footnote',()=>{if(!editor||blocked||composing)return;const sel=editor.state.selection;if(sel.$from.parent.type.name!=='paragraph'||sel.$to.parent!==sel.$from.parent){note.textContent='Place the cursor inside a paragraph to insert a footnote.';return;}const value=window.prompt('Footnote text');if(value===null)return;const attrs={id:crypto.randomUUID(),text:value.trim()};try{if(!validFootnote(attrs))throw Error('Footnote text must contain 1–2000 characters.');const tr=editor.state.tr.insert(sel.to,editor.state.schema.nodes.officeFootnote.create(attrs));tr.doc.check();checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);editor.commands.focus();}catch(e){note.textContent=e.message;}}));
  const imageInput=el('input');imageInput.type='file';imageInput.accept='image/png,image/jpeg';imageInput.hidden=true;imageInput.setAttribute('aria-label','Choose image');panel.append(imageInput);insert.append(button('Insert image',()=>imageInput.click()));imageInput.addEventListener('change',async()=>{const image=imageInput.files?.[0];imageInput.value='';if(!image)return;try{const attrs=await rasterizeImage(image,doc);insertBlock({type:'officeImage',attrs});}catch(e){note.textContent=e.message;}});
  insert.append(button('Edit selected image',()=>{if(!editor||blocked||composing)return;const sel=editor.state.selection;if(!(sel instanceof NodeSelection)||sel.node.type.name!=='officeImage'){note.textContent='Select an image before editing it.';return;}const alt=window.prompt('Image description',sel.node.attrs.alt);if(alt===null)return;const width=window.prompt('Image width in pixels (32–1600)',String(sel.node.attrs.width));if(width===null)return;const attrs={...sel.node.attrs,alt,width:Number(width)};try{if(!validImage(attrs))throw Error('Invalid image description or width.');const tr=editor.state.tr.setNodeMarkup(sel.from,undefined,attrs);checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);}catch(e){note.textContent=e.message;}}));
  tool('Subscript',e=>e.chain().focus().toggleMark('subscript').run(),{richOnly:true,pressed:e=>e.isActive('subscript')});tool('Superscript',e=>e.chain().focus().toggleMark('superscript').run(),{richOnly:true,pressed:e=>e.isActive('superscript')});tool('Clear formatting',e=>e.chain().focus().unsetAllMarks().clearNodes().run(),{richOnly:true});
  for(const color of HIGHLIGHTS){tool('Highlight '+color,e=>e.chain().focus().setMark('highlight',{color}).run(),{richOnly:true,pressed:e=>e.isActive('highlight',{color})});}tool('Remove highlight',e=>e.chain().focus().unsetMark('highlight').run(),{richOnly:true});
  const symbols={'Undo':'↶','Redo':'↷','Bold':'B','Italic':'I','Underline':'U','Strike':'S','Bullets':'• List','Numbered list':'1. List'};
  for(const b of [...tools.children]){
   const name=b.textContent;
   if(Object.hasOwn(symbols,name)){b.setAttribute('aria-label',name);b.title=name;b.textContent=symbols[name];primary.append(b);}
   else if(/equation|academic|citation|research|reference/i.test(name))refs.append(b);
   else if(/row|column|cell|table/i.test(name))table.append(b);
   else if(name==='Link'||name==='Remove link')insert.append(b);
   else format.append(b);
  }
  for(const node of [...typography.children]){const label=node.querySelector('span')?.textContent;if(label==='Font family'||label==='Font size')primary.append(node);else if(label==='Alignment'||label==='Text color')primary.append(node);else format.append(node);}
  for(const node of [...pageSettings.children])file.append(node);
  const printShortcut=button('Print',()=>print.click());printShortcut.title='Print / Save PDF';
  const styleSelect=el('select');styleSelect.setAttribute('aria-label','Paragraph style');
  for(const [value,name] of [['p','Normal text'],...Array.from({length:6},(_,i)=>[String(i+1),'Heading '+(i+1)])]){const o=el('option',name);o.value=value;styleSelect.append(o);}
  styleSelect.addEventListener('change',()=>{if(!active||!editor||composing)return;if(styleSelect.value==='p')editor.chain().focus().setParagraph().run();else editor.chain().focus().setHeading({level:Number(styleSelect.value)}).run();sync();});
  const readStyle=()=>{if(editor&&active)styleSelect.value=editor.isActive('heading')?String(editor.getAttributes('heading').level):'p';};
  styleInputs.push({select:styleSelect,read:e=>e.isActive('heading')?e.getAttributes('heading').level:'p'});
  const items=[...primary.children],cmd=n=>items.find(b=>b.getAttribute('aria-label')===n),input=n=>items.find(b=>b.querySelector('select')?.getAttribute('aria-label')===n);
  // Icon geometry is bundled locally. Preserve real buttons, command handlers and names.
  const icons={
   Undo:'M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12',
   Redo:'m15 14 5-5-5-5 M20 9H10a6 6 0 0 0 0 12',
   Print:'M7 8V3h10v5 M7 16H4V9h16v7h-3 M7 13h10v8H7z M16 11h1',
   Bullets:'M9 6h12 M9 12h12 M9 18h12 M3 6h.1 M3 12h.1 M3 18h.1',
   'Numbered list':'M10 6h11 M10 12h11 M10 18h11 M3 4h2v5 M3 12h3l-3 4h3 M3 19h3',
   'Document outline':'M3 4h18v16H3z M9 4v16 M5 8h2 M5 12h2 M5 16h2'
  };
  function drawIcon(b,name){if(!b)return;b.setAttribute('aria-label',name);b.title=b.title||name;const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','18');svg.setAttribute('height','18');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',icons[name]);svg.append(path);b.replaceChildren(svg);}
  for(const name of ['Undo','Redo','Bullets','Numbered list'])drawIcon(cmd(name),name);
  drawIcon(printShortcut,'Print');drawIcon(outlineShortcut,'Document outline');
  primary.replaceChildren(...[outlineShortcut,cmd('Undo'),cmd('Redo'),printShortcut,styleSelect,input('Font family'),input('Font size'),cmd('Bold'),cmd('Italic'),cmd('Underline'),cmd('Strike'),input('Text color'),input('Alignment'),cmd('Bullets'),cmd('Numbered list')].filter(Boolean));
  const selectAll=button('Select all',()=>{if(editor&&active&&!composing)editor.chain().focus().selectAll().run();});selectAll.addEventListener('mousedown',e=>e.preventDefault());edit.append(selectAll);
  const find=button('Find text',()=>{if(!editor||!active)return;const q=window.prompt('Find text');if(!q)return;let match=null;const start=editor.state.selection.to;editor.state.doc.descendants((n,pos)=>{if(!n.isText||match)return;const i=n.text.indexOf(q,Math.max(0,start-pos));if(i>=0)match={from:pos+i,to:pos+i+q.length};});if(!match)editor.state.doc.descendants((n,pos)=>{if(!n.isText||match)return;const i=n.text.indexOf(q);if(i>=0)match={from:pos+i,to:pos+i+q.length};});if(match){editor.chain().focus().setTextSelection(match).scrollIntoView().run();}else note.textContent='No matching text found.';});edit.append(find);
  const replace=button('Replace text',()=>{if(!editor||!active||composing)return;const q=window.prompt('Find text to replace');if(!q)return;const replacement=window.prompt('Replace all matches with');if(replacement===null)return;const hits=[];editor.state.doc.descendants((n,pos)=>{if(!n.isText)return;let i=0;while((i=n.text.indexOf(q,i))>=0){hits.push({from:pos+i,to:pos+i+q.length});i+=q.length;}});if(!hits.length){note.textContent='No matching text found.';return;}if(!window.confirm('Replace '+hits.length+' matching text occurrence(s)?'))return;const tr=editor.state.tr;for(const hit of hits.reverse())tr.insertText(replacement,hit.from,hit.to);editor.view.dispatch(tr);note.textContent='Replaced '+hits.length+' occurrence(s).';});edit.append(replace);
  // Arrow keys provide a predictable keyboard path through each disclosure menu.
  menuBar.addEventListener('keydown',event=>{
   const details=event.target.closest('details');if(!details)return;
   const summary=details.querySelector('summary');
   if(event.target===summary&&(event.key==='ArrowDown'||event.key==='ArrowUp')){
    event.preventDefault();details.open=true;
    const options=[...details.querySelectorAll('.modern-menu-items button:not(:disabled):not([hidden])')];
    (event.key==='ArrowDown'?options[0]:options.at(-1))?.focus();return;
   }
   if(event.target.tagName!=='BUTTON'||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
   const options=[...details.querySelectorAll('.modern-menu-items button:not(:disabled):not([hidden])')];const index=options.indexOf(event.target);if(index<0||!options.length)return;
   event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?options.length-1:(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;options[next].focus();
  });
  // Each menu contains real commands from the original editor. Close on Escape or outside pointer.
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){for(const d of menuBar.querySelectorAll('details[open]')){d.open=false;d.querySelector('summary').focus();}}});
  doc.addEventListener('pointerdown',event=>{if(!menuBar.contains(event.target))for(const d of menuBar.querySelectorAll('details[open]'))d.open=false;});
  menuBar.addEventListener('click',event=>{if(event.target.closest('button')&&!event.target.closest('button').disabled)for(const d of menuBar.querySelectorAll('details[open]'))d.open=false;});
  ribbon.replaceChildren(menuBar,primary);
 }
 mode(false);refresh();
 if(rich)enter();
 return {get blocked(){return blocked||composing;},get active(){return active;},get rich(){return rich;}};
}

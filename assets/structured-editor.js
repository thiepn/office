import {Editor,getSchema} from '@tiptap/core';
import {DOMParser as PMDOMParser} from '@tiptap/pm/model';
import {Selection,NodeSelection,TextSelection} from '@tiptap/pm/state';
import {PAGE_DEFAULTS,HIGHLIGHTS,validatePageSettings,validImage,V2_FONT_NAMES,validPointSize,validColor,validParagraphValue,colorCSS,validFootnote,footnoteIndex,validateSection} from './page-format.js';
import {OfficeImage,OfficePageBreak,OfficeSectionBreak,OfficeFootnote,Highlight,Subscript,Superscript,pageLayoutExtension,clipboardHTML,rasterizeImage,createPrintSurface} from './page-editor.js';
import {Typography,ParagraphStyle,GuestTypography,GuestParagraph,LinkedParagraphStyles,LinkedCharacterStyle,LinkedBlockStyles} from './authoring-extensions.js';
import {FONTS,SIZES,COLORS,ALIGN,SPACING,DEFAULT_LAYOUT,validateLayout,pageWidth} from './authoring-format.js';
import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
import {sourceToJSON,jsonToSource} from './visual.js';
import {exportMarkdown} from './markdown-export.js';
import {safeLink,validateRich,richText} from './rich-format.js';
import {InlineEquation,DisplayEquation,selectedEquation,createEquationDialog} from './equation-extension.js';
import {equationSourceExport,equationInventory} from './equation-format.js';
import {AcademicIndex,AcademicBlock,AcademicReference,GuestAcademicReference,createAcademicDialog,currentAcademic,currentReference,setChapterReferenceTargets,revealAcademicTarget} from './academic-extension.js';
import {academicIndex,targetText} from './academic-format.js';
import {ResearchIndex,ResearchCatalog,ResearchCitation,createResearchDialog,researchSources,selectedCitation} from './research-extension.js';
import {createPublicationDialog} from './publication-dialog.js';
import {inspectGuestDocument,locateNodePath} from './v3/document-doctor.js';
import {availableParagraphStyles,paragraphPreset,applyParagraphPreset,linkedStyles,changeStyleDefinition,normalizeLinkedContent,availableCharacterStyles,characterPreset,applyCharacterStyle,changeCharacterStyleDefinition,unlinkCharacterStyle,availableBlockStyles,blockStylePreset,currentStyledBlock,applyBlockStyle,changeBlockStyleDefinition} from './v3/paragraph-presets.js';

function officeExtensions(guest=false,layoutExtension=null){return [
   StarterKit.configure({heading:{levels:guest?[1,2,3,4,5,6]:[1,2,3]},trailingNode:false,link:{openOnClick:false,autolink:false,linkOnPaste:false,HTMLAttributes:{target:'_blank',rel:'noopener noreferrer'},isAllowedUri:(url,ctx)=>safeLink(url)&&ctx.defaultValidate(url)}}),
   TableKit.configure({table:{resizable:guest}}),
  ...(guest?[GuestTypography,ParagraphStyle,GuestParagraph,LinkedParagraphStyles,LinkedCharacterStyle,LinkedBlockStyles]:[Typography,ParagraphStyle]),InlineEquation,DisplayEquation,AcademicBlock,guest?GuestAcademicReference:AcademicReference,AcademicIndex,ResearchCatalog,ResearchCitation,ResearchIndex,...(guest?[OfficeImage,OfficePageBreak,OfficeSectionBreak,OfficeFootnote,Highlight,Subscript,Superscript,...(layoutExtension?[layoutExtension]:[])]:[])];}
export function validateStructuredImport(rich,guest=false){
 validateRich(rich,guest);const schema=getSchema(officeExtensions(guest&&rich.version>=2));const node=schema.nodeFromJSON(rich.content);node.check();
 // Reject a payload that would lose any supplied node or mark attributes.
 function preserved(input,output){if(input.type!==output.type||input.text!==output.text)return false;for(const [k,v] of Object.entries(input.attrs??{}))if(JSON.stringify(v)!==JSON.stringify(output.attrs?.[k]))return false;for(const field of ['content','marks']){const x=input[field]??[],y=output[field]??[];if(x.length!==y.length)return false;if(field==='marks'){if(x.some(v=>!y.some(w=>preserved(v,w))))return false;}else if(x.some((v,i)=>!preserved(v,y[i])))return false;}return true;}
 if(!preserved(rich.content,node.toJSON()))throw new Error('Structured file does not round-trip through the editor schema.');
 return rich;
}
export function mountVisual({paper,body,label,onChange,onRecovery,onRichExport,initialRich,onPrintTitle,onEquationExport,onBibExport,onDocxExport,onTextExport,onOriginalExport,onHTMLExport,onMarkdownExport,workspaceSources=null,workspaceReferences=null,initialTarget=null,modern=false}){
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
 let workspaceRefresh=()=>{};
 const checkRich=value=>validateRich(value,modern);
 const hasExternalReference=n=>n.type==='academicReference'&&!!n.attrs?.targetDocumentId||(n.content??[]).some(hasExternalReference);
 const snapshot=content=>{const normalized=modern?normalizeLinkedContent(content):content;return {...rich,...(modern?{version:rich?.version===3||normalized.attrs?.officeStyles||hasExternalReference(normalized)?3:2,page:{...page}}:{}),content:normalized,...(layout?{layout}:{})};};
 const noteList=el('section');noteList.className='office-footnote-list';noteList.hidden=true;noteList.setAttribute('aria-label','Document footnotes');if(modern)frame.append(noteList);
 let printSurface=null;
 function clearPrintSurface(){printSurface?.remove();printSurface=null;frame.classList.remove('office-has-print-surface');}
 function preparePrintSurface(){if(!modern||!active||!editor||blocked||composing)return;clearPrintSurface();printSurface=createPrintSurface(editor.view.dom);let section=0;const hasSections=editor.getJSON().content.some(n=>n.type==='officeSectionBreak');if(hasSections)for(const block of printSurface.children){if(block.hasAttribute('data-office-section-break'))section++;else block.dataset.officeSection='s'+section;}frame.insertBefore(printSurface,noteList);frame.classList.add('office-has-print-surface');}
 if(modern){window.addEventListener('beforeprint',preparePrintSurface);window.addEventListener('afterprint',clearPrintSurface);}
 const pageStatus=el('p');pageStatus.className='office-page-status';pageStatus.setAttribute('aria-live','off');
 const researchDialog=createResearchDialog(doc,panel,content=>checkRich(snapshot(content)),message=>{note.textContent=message;},onBibExport,modern?workspaceSources:null);
 const academicDialog=createAcademicDialog(doc,panel,content=>checkRich(snapshot(content)),message=>{note.textContent=message;},modern?workspaceReferences:null);
 const equationDialog=createEquationDialog(doc,panel,message=>{note.textContent=message;},content=>checkRich(snapshot(content)),{publishing:modern});
 const equationExport=button('Export equation sources',()=>{if(rich&&onEquationExport)onEquationExport(equationSourceExport(rich.content));});tools.append(equationExport);
 const layoutStyle=el('style');layoutStyle.dataset.officePrint='';doc.head.append(layoutStyle);
 function applyLayout(){const p=layout??DEFAULT_LAYOUT;const sections=modern?(editor?.getJSON()??rich?.content)?.content?.filter(n=>n.type==='officeSectionBreak').map(n=>validateSection(n.attrs))??[]:[];frame.style.setProperty('--office-page-width',Math.max(pageWidth(p),...sections.map(x=>pageWidth(x.layout)))+'mm');frame.style.setProperty('--office-margin',p.margin+'mm');layoutStyle.textContent='@page { size: '+p.paper+' '+p.orientation+'; margin: '+p.margin+'mm;'+(modern&&page.mode==='pages'?' @top-left { content: '+JSON.stringify(page.header)+'; font-size:9pt; color:#555; } @bottom-left { content: '+JSON.stringify(page.footer)+'; font-size:9pt; color:#555; } '+(page.pageNumbers?'@bottom-right { content: counter(page); font-size:9pt; }':''):'')+' }';if(sections.length){const scopes=[{layout:p,page},...sections];layoutStyle.textContent+=scopes.map((a,i)=>'@page officeSection'+i+' { size: '+a.layout.paper+' '+a.layout.orientation+'; margin: '+a.layout.margin+'mm; @top-left { content: '+JSON.stringify(a.page.header)+'; font-size:9pt; } @bottom-left { content: '+JSON.stringify(a.page.footer)+'; font-size:9pt; } @bottom-right { content: '+(a.page.pageNumbers?'counter(page)':'none')+'; font-size:9pt; } } @media print { [data-office-section="s'+i+'"] { page: officeSection'+i+'; } }').join('\n');}if(modern)editor?.view.dispatch(editor.state.tr.setMeta('officeLayoutRefresh',true).setMeta('addToHistory',false));}
 function refreshFootnotes(){if(!modern||!editor)return;let nodes;try{nodes=footnoteIndex(editor.getJSON());}catch{return;}for(const ref of editor.view.dom.querySelectorAll('[data-office-footnote]')){const n=nodes.get(ref.dataset.officeFootnote);if(n){ref.textContent=String(n.number);ref.setAttribute('aria-label','Footnote '+n.number+': '+n.text);}}noteList.replaceChildren();noteList.hidden=nodes.size===0;if(!nodes.size)return;noteList.append(el('h2','Notes'),el('p','Page view displays measured notes beside their references. Print / Save PDF offers a print-ready local PDF with native page footnotes. The optional browser print fallback places notes at the end.'));const list=el('ol');for(const n of nodes.values()){const item=el('li'),text=el('span',n.text);const b=button('Edit',()=>editFootnote(n.id));b.setAttribute('aria-label','Edit footnote '+n.number);item.append(text,b);list.append(item);}noteList.append(list);}
 function refreshOutline(){outlineList.replaceChildren();if(!editor)return;editor.state.doc.descendants((n,pos)=>{if(n.type.name!=='heading')return;const b=button(n.textContent||'Untitled heading',()=>{editor.chain().focus().setTextSelection(pos+1).run();const dom=editor.view.nodeDOM(pos);if(dom?.nodeType===1)dom.scrollIntoView({block:'nearest'});});b.className='outline-heading';b.dataset.level=String(n.attrs.level);outlineList.append(b);});if(!outlineList.children.length)outlineList.append(el('p','Add headings to navigate your document.'));}

 function mode(v){active=v;body.hidden=v;label.hidden=v;body.readOnly=!!rich;panel.hidden=!v;source.setAttribute('aria-pressed',String(!v));visual.setAttribute('aria-pressed',String(v));convert.hidden=!!rich;structuredExport.hidden=!rich;typography.hidden=!rich;pageSettings.hidden=!rich;applyLayout();}
 function error(v,message){blocked=v;recovery.hidden=!v;note.textContent=message;editor?.view.dom.setAttribute('aria-invalid',String(v));}
 function refresh(){
  equationExport.hidden=!rich||!editor||!active||!equationInventory(rich.content).length;
  for(const item of selectionControls){item.b.hidden=item.richOnly&&!rich;item.b.disabled=!editor||!active||composing||!!item.can&&!item.can(editor);if(item.pressed)item.b.setAttribute('aria-pressed',String(!!editor&&item.pressed(editor)));}
  if(editor&&active){for(const {select,read} of styleInputs)select.value=String(read(editor)??'');}
  workspaceRefresh();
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
   if(workspaceReferences&&initialTarget){revealAcademicTarget(editor,initialTarget);initialTarget=null;}
   if(workspaceReferences&&hasExternalReference(content)){const current=editor;void workspaceReferences.list().then(chapters=>{if(editor===current&&!current.isDestroyed)setChapterReferenceTargets(current,chapters);}).catch(()=>{});}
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
 tool('Insert cross-reference',e=>{academicDialog.open(e,'reference');return false;},{richOnly:true,can:e=>!!workspaceReferences||academicIndex(e.getJSON()).size>0});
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
 function browserPrint(){if(!active||!editor||blocked||composing)return;if(modern&&footnoteIndex(editor.getJSON()).size&&!window.confirm('Browser PDF places footnotes in a Notes section at the end. Continue?'))return;const old=doc.title;doc.title=onPrintTitle?.()||old;doc.body.classList.add('office-printing');if(modern)preparePrintSurface();const clean=()=>{clearPrintSurface();doc.body.classList.remove('office-printing');doc.title=old;};window.addEventListener('afterprint',clean,{once:true});try{window.print();}catch{clean();}}
 const print=button('Print / Save PDF',()=>{if(!active||!editor||blocked||composing)return;if(modern&&footnoteIndex(editor.getJSON()).size){publication.open({printDocument:true,browserPrint});return;}browserPrint();});pageSettings.append(print);
 tool('Toggle header row',e=>e.chain().focus().toggleHeaderRow().run(),{richOnly:true,can:e=>e.can().toggleHeaderRow()});
 tool('Toggle header column',e=>e.chain().focus().toggleHeaderColumn().run(),{richOnly:true,can:e=>e.can().toggleHeaderColumn()});
 if(modern){
  panel.classList.add('modern-authoring');controls.classList.add('modern-mode');panel.append(pageStatus);
  const primary=el('div');primary.className='modern-toolbar';
  const menuBar=el('div');menuBar.className='modern-menu-bar';
  const categories=new Map();
  function group(name){if(categories.has(name))return categories.get(name);const details=el('details');details.className='modern-menu';const summary=el('summary',name),items=el('div');items.className='modern-menu-items';details.append(summary,items);menuBar.append(details);categories.set(name,items);details.addEventListener('toggle',()=>{if(details.open)for(const other of menuBar.querySelectorAll('details'))if(other!==details)other.open=false;workspaceRefresh();});return items;}
  const file=group('File'),edit=group('Edit'),insert=group('Insert'),format=group('Format'),table=group('Table'),refs=group('References'),view=group('View');
  file.append(structuredExport,print,publicationButton);const word=button('Download Word (.docx)',()=>{if(rich&&!blocked&&!composing)onDocxExport?.(rich);});const textFile=button('Download plain text',()=>{if(rich&&!blocked&&!composing)onTextExport?.(rich);});file.append(word,textFile,button('Download current Markdown',()=>{if(!rich||blocked||composing)return;try{const result=exportMarkdown(rich);if(result.warnings.length&&!window.confirm(result.warnings.join('\n')+'\nContinue with semantic Markdown export?'))return;onMarkdownExport?.(result.markdown);}catch(e){note.textContent=e.message;}}),button('Download original Markdown',()=>onOriginalExport?.()),button('Download HTML',()=>{if(!editor||blocked||composing)return;try{const root=doc.createElement('div');root.innerHTML=editor.getHTML();const warnings=root.querySelectorAll('[data-office-academic-reference],[data-office-citation],[data-office-bibliography]');if(warnings.length||root.querySelector('[data-office-equation],[data-office-academic-block],[data-office-footnote],[data-office-section-break]')){note.textContent='HTML export cannot preserve academic structures, equations or notes; use native Office, Word (supported content) or LaTeX.';return;}const title=el('span',onPrintTitle?.()||'Untitled').innerHTML;const css='body{max-width:800px;margin:2rem auto;padding:0 1rem;font:11pt/1.5 Arial,sans-serif;color:#202124} img{max-width:100%;height:auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:.4rem} [data-office-page-break]{break-after:page}';onHTMLExport?.('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;"><title>'+title+'</title><style>'+css+'</style></head><body>'+root.innerHTML+'</body></html>');}catch(e){note.textContent=e.message;}}));controls.classList.remove('modern-mode');controls.classList.add('modern-mode-switch');
  const outlineToggle=button('Toggle outline',()=>{outline.hidden=!outline.hidden;work.classList.toggle('outline-hidden',outline.hidden);outlineShortcut.setAttribute('aria-pressed',String(!outline.hidden));outlineToggle.setAttribute('aria-pressed',String(!outline.hidden));});view.append(outlineToggle);
  const outlineShortcut=button('Document outline',()=>outlineToggle.click());outlineShortcut.setAttribute('aria-label','Document outline');outlineShortcut.setAttribute('aria-pressed','true');outlineShortcut.title='Show or hide document outline';outlineToggle.setAttribute('aria-pressed','true');
  const displayMode=button('Pages / Pageless',()=>{if(!editor||blocked||composing)return;page={...page,mode:page.mode==='pages'?'pageless':'pages'};applyLayout();sync();});view.append(displayMode);
  const presetDialog=el('dialog');presetDialog.className='office-equation-dialog';presetDialog.setAttribute('aria-label','Paragraph presets');
  const presetSelect=el('select');presetSelect.setAttribute('aria-label','Paragraph preset');
  const presetStatus=el('p');presetStatus.setAttribute('aria-live','polite');
  const presetField=(name,input)=>{const label=el('label',name);input.setAttribute('aria-label',name);label.append(input);return label;};
  const styleFont=el('select'),styleSize=el('input'),styleColor=el('input'),styleSpacing=el('select'),styleBold=el('input'),styleName=el('input'),keepNext=el('input'),keepTogether=el('input'),widows=el('input'),orphans=el('input');keepNext.type=keepTogether.type='checkbox';for(const f of [widows,orphans]){f.type='number';f.min=1;f.max=6;f.step=1;}
  const styleAlign=el('select');for(const v of ALIGN){const o=el('option',v[0].toUpperCase()+v.slice(1));o.value=v;styleAlign.append(o);}
  const styleGeometry=[['indentPt','officeIndent','Style left indent (pt)',0,180],['rightIndentPt','officeRightIndent','Style right indent (pt)',0,180],['firstLinePt','officeFirstLine','Style first-line indent (pt)',-72,72],['beforePt','officeBefore','Style space before (pt)',0,72],['afterPt','officeAfter','Style space after (pt)',0,72]].map(([prop,attr,label,min,max])=>{const input=el('input');input.type='number';input.min=min;input.max=max;input.step=1;return {prop,attr,label,input};});
  styleSize.type='number';styleSize.min=6;styleSize.max=96;styleSize.step=.5;styleColor.type='color';styleBold.type='checkbox';styleName.maxLength=80;
  for(const [v,t] of Object.entries(V2_FONT_NAMES)){const o=el('option',t);o.value=v;styleFont.append(o);}
  for(const v of SPACING){const o=el('option',String(v));o.value=String(v);styleSpacing.append(o);}
  function fillStyle(){const p=paragraphPreset(presetSelect.value,linkedStyles(editor.state));styleFont.value=p.typography.font;styleSize.value=String(p.typography.size);styleColor.value=p.typography.color;styleSpacing.value=String(p.attrs.officeSpacing);styleAlign.value=p.attrs.officeAlign;for(const f of styleGeometry)f.input.value=String(p.attrs[f.attr]??0);styleBold.checked=p.bold;keepNext.checked=p.constraints.keepWithNext;keepTogether.checked=p.constraints.keepTogether;widows.value=String(p.constraints.widowLines);orphans.value=String(p.constraints.orphanLines);}
  function fillPresets(id){const styles=availableParagraphStyles(linkedStyles(editor.state));presetSelect.replaceChildren();for(const item of styles){const o=el('option',item.name);o.value=item.id;presetSelect.append(o);}presetSelect.value=styles.some(s=>s.id===id)?id:styles[0].id;fillStyle();}
  presetSelect.addEventListener('change',fillStyle);
  function commitStyle(tr){checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);sync();}
  function properties(){const size=Number(styleSize.value);if(!validPointSize(size))throw Error('Choose a valid font size.');const geometry={};for(const f of styleGeometry){const v=Number(f.input.value);if(f.input.value.trim()===''||!validParagraphValue(f.attr,v))throw Error('Invalid '+f.label+'.');geometry[f.prop]=v;}return {font:styleFont.value,sizePt:size,color:styleColor.value,lineHeight:Number(styleSpacing.value),align:styleAlign.value,...geometry,bold:styleBold.checked,keepWithNext:keepNext.checked,keepTogether:keepTogether.checked,widowLines:Number(widows.value),orphanLines:Number(orphans.value)};}
  presetDialog.append(el('h2','Paragraph presets'),el('p','Apply a linked paragraph or heading style. This explicitly upgrades the document to the guest-only V3 structured format. Definition changes update linked paragraphs while preserving distinct direct overrides.'),presetField('Paragraph preset',presetSelect),button('Apply paragraph preset',()=>{
   if(!editor||blocked||composing)return;
   try{commitStyle(applyParagraphPreset(editor.state,presetSelect.value));presetDialog.close();editor.view.focus();}catch(e){presetStatus.textContent=e.message;}
  }),el('h3','Edit style definition'),presetField('Style font',styleFont),presetField('Style font size',styleSize),presetField('Style text color',styleColor),presetField('Style line spacing',styleSpacing),presetField('Style alignment',styleAlign),...styleGeometry.map(f=>presetField(f.label,f.input)),presetField('Style bold',styleBold),presetField('Keep with next',keepNext),presetField('Keep paragraph together',keepTogether),presetField('Widow lines',widows),presetField('Orphan lines',orphans),button('Update linked style',()=>{
   if(!editor||blocked||composing)return;
   try{commitStyle(changeStyleDefinition(editor.state,presetSelect.value,properties()));fillStyle();presetStatus.textContent='Style updated across linked paragraphs.';}catch(e){presetStatus.textContent=e.message;}
  }),presetField('New paragraph style name',styleName),button('Create paragraph style',()=>{
   if(!editor||blocked||composing)return;
   try{const id='style-'+crypto.randomUUID();commitStyle(changeStyleDefinition(editor.state,id,properties(),{create:true,name:styleName.value.trim()}));styleName.value='';fillPresets(id);presetStatus.textContent='Style created. Apply it to selected paragraphs.';}catch(e){presetStatus.textContent=e.message;}
  }),presetStatus,button('Cancel',()=>presetDialog.close()));panel.append(presetDialog);
  const presetButton=button('Paragraph presets',()=>{if(!editor||blocked||composing||!rich)return;presetStatus.textContent='';fillPresets(editor.state.selection.$from.parent.attrs.officeStyleId??'body');presetDialog.showModal();});presetButton.addEventListener('mousedown',e=>e.preventDefault());format.append(presetButton);
  const charDialog=el('dialog');charDialog.className='office-equation-dialog office-research-dialog';charDialog.setAttribute('aria-label','Character styles');
  const charSelect=el('select'),charName=el('input'),charFont=el('select'),charSize=el('input'),charColor=el('input'),charStatus=el('p');charStatus.setAttribute('aria-live','polite');charName.maxLength=80;
  charSize.type='number';charSize.min=6;charSize.max=96;charSize.step=.5;charColor.type='color';
  for(const [v,t] of Object.entries(V2_FONT_NAMES)){const o=el('option',t);o.value=v;charFont.append(o);}
  const charFlags=['bold','italic','underline','strike'].map(k=>{const input=el('input');input.type='checkbox';return {k,input};});
  function fillCharacter(){const p=characterPreset(charSelect.value,linkedStyles(editor.state));charFont.value=p.font??'serif';charSize.value=String(p.sizePt??12);charColor.value=p.color??'#202124';for(const {k,input} of charFlags)input.checked=p[k]===true;}
  function fillCharacters(id){const styles=availableCharacterStyles(linkedStyles(editor.state));charSelect.replaceChildren();for(const item of styles){const o=el('option',item.name);o.value=item.id;charSelect.append(o);}charSelect.value=styles.some(s=>s.id===id)?id:styles[0]?.id??'';if(charSelect.value)fillCharacter();}
  charSelect.addEventListener('change',fillCharacter);
  function charProperties(){const sizePt=Number(charSize.value);if(!validPointSize(sizePt))throw Error('Choose a valid font size.');return {font:charFont.value,sizePt,color:charColor.value,...Object.fromEntries(charFlags.map(({k,input})=>[k,input.checked]))};}
  charDialog.append(el('h2','Character styles'),el('p','Select text before applying a style. Linked styles persist in native Office documents; Word and PDF retain their concrete formatting. Definition updates preserve differing direct overrides.'),presetField('Character style',charSelect),
   button('Apply character style',()=>{if(!editor||blocked||composing)return;try{commitStyle(applyCharacterStyle(editor.state,charSelect.value));charDialog.close();editor.view.focus();}catch(e){charStatus.textContent=e.message;}}),
   button('Unlink selected character style',()=>{if(!editor||blocked||composing)return;try{commitStyle(unlinkCharacterStyle(editor.state));charDialog.close();editor.view.focus();}catch(e){charStatus.textContent=e.message;}}),
   el('h3','Edit character style definition'),presetField('Character style font',charFont),presetField('Character style size',charSize),presetField('Character style color',charColor),...charFlags.map(({k,input})=>presetField('Character style '+k,input)),
   button('Update character style',()=>{if(!editor||blocked||composing)return;try{commitStyle(changeCharacterStyleDefinition(editor.state,charSelect.value,charProperties()));fillCharacter();charStatus.textContent='Character style updated.';}catch(e){charStatus.textContent=e.message;}}),
   presetField('New character style name',charName),button('Create character style',()=>{if(!editor||blocked||composing)return;try{const id='style-'+crypto.randomUUID();commitStyle(changeCharacterStyleDefinition(editor.state,id,charProperties(),{create:true,name:charName.value.trim()}));charName.value='';fillCharacters(id);charStatus.textContent='Character style created.';}catch(e){charStatus.textContent=e.message;}}),charStatus,button('Cancel',()=>charDialog.close()));
  panel.append(charDialog);const charButton=button('Character styles',()=>{if(!editor||blocked||composing||!rich)return;charStatus.textContent='';fillCharacters(editor.getAttributes('officeCharacterStyle').id??'emphasis');charDialog.showModal();});charButton.addEventListener('mousedown',e=>e.preventDefault());format.append(charButton);
  for(const kind of ['table','academic']){
   const title=kind==='table'?'Table styles':'Academic styles',d=el('dialog');d.className='office-equation-dialog office-research-dialog';d.setAttribute('aria-label',title);
   const select=el('select'),name=el('input'),status=el('p'),fill=el('input'),stroke=el('input'),width=el('input'),padding=el('input'),font=el('select'),size=el('input'),color=el('input');status.setAttribute('aria-live','polite');name.maxLength=80;
   fill.type=stroke.type=color.type='color';width.type=padding.type=size.type='number';width.min=0;width.max=12;width.step=.25;padding.min=0;padding.max=48;padding.step=.5;size.min=6;size.max=96;size.step=.5;
   for(const [v,t] of Object.entries(V2_FONT_NAMES)){const o=el('option',t);o.value=v;font.append(o);}
   function values(p={}){fill.value=p.background??'#ffffff';stroke.value=p.borderColor??'#6485b6';width.value=String(p.borderWidthPt??1);padding.value=String(p.cellPaddingPt??4);font.value=p.font??'serif';size.value=String(p.sizePt??12);color.value=p.color??'#202124';}
   function refreshStyles(id){const styles=availableBlockStyles(kind,linkedStyles(editor.state));select.replaceChildren();for(const item of styles){const o=el('option',item.name);o.value=item.id;select.append(o);}select.value=styles.some(s=>s.id===id)?id:styles[0]?.id??'';values(select.value?blockStylePreset(kind,select.value,linkedStyles(editor.state)):{});}
   select.addEventListener('change',()=>values(select.value?blockStylePreset(kind,select.value,linkedStyles(editor.state)):{}));
   const properties=()=>({font:font.value,sizePt:Number(size.value),color:color.value,background:fill.value,borderColor:stroke.value,borderWidthPt:Number(width.value),...(kind==='table'?{cellPaddingPt:Number(padding.value)}:{})});
   function change(create){if(!editor||blocked||composing)return;try{const id=create?'style-'+crypto.randomUUID():select.value;commitStyle(changeBlockStyleDefinition(editor.state,kind,id,properties(),create?{create:true,name:name.value.trim()}:{}));name.value='';refreshStyles(id);status.textContent=create?'Style created.':'Linked block style updated.';}catch(e){status.textContent=e.message;}}
   function apply(id){if(!editor||blocked||composing)return;try{commitStyle(applyBlockStyle(editor.state,kind,id));d.close();editor.view.focus();}catch(e){status.textContent=e.message;}}
   d.append(el('h2',title),el('p','Place the cursor inside a block to apply a reusable style. Linked blocks update together. Native Office retains the style identity; PDF projects the supported appearance.'),presetField('Block style',select),button('Apply block style',()=>apply(select.value)),button('Unlink block style',()=>apply(null)),presetField('Block background',fill),presetField('Block border color',stroke),presetField('Block border width (pt)',width),...(kind==='table'?[presetField('Cell padding (pt)',padding)]:[]),presetField('Block font',font),presetField('Block font size',size),presetField('Block text color',color),button('Update block style',()=>change(false)),presetField('New block style name',name),button('Create block style',()=>change(true)),status,button('Cancel',()=>d.close()));panel.append(d);
   const open=button(title,()=>{if(!editor||blocked||composing||!rich)return;status.textContent='';refreshStyles(currentStyledBlock(editor.state,kind)?.node.attrs.officeBlockStyleId);d.showModal();});open.addEventListener('mousedown',e=>e.preventDefault());format.append(open);
  }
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
  const imageDialog=el('dialog');imageDialog.className='office-equation-dialog office-image-dialog';imageDialog.setAttribute('aria-label','Image properties');const imageAlt=el('input'),imageWidth=el('input'),imageSlider=el('input'),imagePreview=el('img'),imageMessage=el('p');imageAlt.maxLength=200;imageWidth.type='number';imageWidth.min='32';imageWidth.max='1600';imageWidth.step='1';imageSlider.type='range';imageSlider.min='32';imageSlider.max='1600';imageSlider.step='1';imageAlt.setAttribute('aria-label','Image description');imageWidth.setAttribute('aria-label','Image width in pixels');imageSlider.setAttribute('aria-label','Resize image');imagePreview.alt='';imagePreview.className='office-image-preview';let imageTarget=null;
  function updateImagePreview(){const width=Number(imageWidth.value);if(Number.isInteger(width)&&width>=32&&width<=1600){imageSlider.value=String(width);imagePreview.style.width=width+'px';}}
  imageSlider.addEventListener('input',()=>{imageWidth.value=imageSlider.value;updateImagePreview();});imageWidth.addEventListener('input',updateImagePreview);
  const applyImage=button('Apply image properties',()=>{if(!editor||blocked||composing||!imageTarget)return;const selected=editor.state.doc.nodeAt(imageTarget.pos);if(!selected||selected.type.name!=='officeImage'||!selected.eq(imageTarget.node)){imageMessage.textContent='The selected image changed. Close and select it again.';return;}const attrs={...selected.attrs,alt:imageAlt.value,width:Number(imageWidth.value)};try{if(!validImage(attrs))throw Error('Invalid image description or width.');const tr=editor.state.tr.setNodeMarkup(imageTarget.pos,undefined,attrs);checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);imageDialog.close();editor.view.focus();}catch(e){imageMessage.textContent=e.message;}});
  imageDialog.append(el('h2','Image properties'),imagePreview,field('Description',imageAlt),field('Width (px)',imageWidth),imageSlider,imageMessage,applyImage,button('Cancel',()=>imageDialog.close()));panel.append(imageDialog);
  insert.append(button('Edit selected image',()=>{if(!editor||blocked||composing)return;const sel=editor.state.selection;if(!(sel instanceof NodeSelection)||sel.node.type.name!=='officeImage'){note.textContent='Select an image before editing it.';return;}imageTarget={pos:sel.from,node:sel.node};imageAlt.value=sel.node.attrs.alt;imageWidth.value=String(sel.node.attrs.width);imagePreview.src=sel.node.attrs.src;imageMessage.textContent='';updateImagePreview();imageDialog.showModal();}));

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
  const tableDialog=el('dialog');tableDialog.className='office-equation-dialog office-table-dialog';tableDialog.setAttribute('aria-label','Insert custom table');const rowCount=el('input'),colCount=el('input'),headerRow=el('input'),tableMessage=el('p');for(const [input,name,value] of [[rowCount,'Table rows',3],[colCount,'Table columns',3]]){input.type='number';input.min='1';input.max='20';input.step='1';input.value=String(value);input.setAttribute('aria-label',name);}headerRow.type='checkbox';headerRow.checked=true;headerRow.setAttribute('aria-label','Use table header row');
  tableDialog.append(el('h2','Insert table'),field('Rows',rowCount),field('Columns',colCount),field('Header row',headerRow),tableMessage,button('Create table',()=>{if(!editor||blocked||composing)return;const rows=Number(rowCount.value),cols=Number(colCount.value);if(!Number.isInteger(rows)||!Number.isInteger(cols)||rows<1||cols<1||rows>20||cols>20){tableMessage.textContent='Enter 1–20 rows and columns.';return;}try{editor.chain().focus().insertTable({rows,cols,withHeaderRow:headerRow.checked}).run();sync();tableDialog.close();editor.view.focus();}catch(e){tableMessage.textContent=e.message;}}),button('Cancel',()=>tableDialog.close()));panel.append(tableDialog);table.append(button('Insert custom table',()=>{if(!editor||blocked||composing)return;tableMessage.textContent='';tableDialog.showModal();}));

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
  const selectAll=button('Select all',()=>{
   if(!editor||!active||composing)return;
   // Close the menu before focusing the contenteditable. For a single textblock
   // keep both selection endpoints inside editable text, not page widgets.
   for(const d of menuBar.querySelectorAll('details[open]'))d.open=false;
   const view=editor.view,document=view.state.doc;
   view.focus();
   if(document.childCount===1&&document.firstChild.isTextblock){
    view.dispatch(view.state.tr.setSelection(TextSelection.create(document,1,1+document.firstChild.content.size)).scrollIntoView().setMeta('addToHistory',false));
    view.focus();
   }else editor.commands.selectAll();
  });selectAll.addEventListener('mousedown',e=>e.preventDefault());edit.append(selectAll);
  const find=button('Find text',()=>openFind(false));edit.append(find);
  const replace=button('Replace text',()=>openFind(true));edit.append(replace);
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

  // Non-document view controls; never serialized or entered into undo history.
  const viewBar=el('div');viewBar.className='office-view-bar';
  const zoom=el('select');zoom.setAttribute('aria-label','Document zoom');
  for(const [value,label] of [['fit','Fit width'],['0.75','75%'],['0.9','90%'],['1','100%'],['1.1','110%'],['1.25','125%'],['1.5','150%']]){const o=el('option',label);o.value=value;zoom.append(o);}zoom.value='1';
  const zoomLabel=el('label','Zoom');zoomLabel.append(zoom);
  const ruler=el('div');ruler.className='office-ruler';ruler.setAttribute('aria-label','Page ruler');const ticks=el('div');ticks.className='office-ruler-ticks';const leftMargin=el('span'),rightMargin=el('span');leftMargin.className='office-ruler-shade start';rightMargin.className='office-ruler-shade end';
  const marginHandle=el('input');marginHandle.type='range';marginHandle.min='0';marginHandle.max='3';marginHandle.step='1';marginHandle.setAttribute('aria-label','Adjust page margins on ruler');
  const marginLabel=el('span');marginLabel.className='office-ruler-value';const supportedMargins=[12,20,25,30];ruler.append(ticks,leftMargin,rightMargin,marginHandle,marginLabel);host.before(ruler);
  const rulerToggle=button('Ruler',()=>{ruler.hidden=!ruler.hidden;rulerToggle.setAttribute('aria-pressed',String(!ruler.hidden));});rulerToggle.setAttribute('aria-pressed','true');
  const focusToggle=button('Focus mode',()=>{const enabled=doc.body.classList.toggle('office-focus-mode');focusToggle.setAttribute('aria-pressed',String(enabled));focusToggle.textContent=enabled?'Exit focus':'Focus mode';requestAnimationFrame(updateScale);});focusToggle.setAttribute('aria-pressed','false');
  const academicPanel=el('aside');academicPanel.className='office-academic-inspector';academicPanel.hidden=true;academicPanel.setAttribute('aria-label','Academic workspace');const academicHeader=el('header');academicHeader.append(el('h2','Academic workspace'));const academicClose=button('Close',()=>{academicToggle.click();academicToggle.focus();});academicHeader.append(academicClose);academicPanel.append(academicHeader);const academicSummary=el('div');academicSummary.className='office-academic-summary';academicPanel.append(academicSummary);
  const academicToggle=button('Academic tools',()=>{academicPanel.hidden=!academicPanel.hidden;work.classList.toggle('academic-open',!academicPanel.hidden);academicToggle.setAttribute('aria-pressed',String(!academicPanel.hidden));requestAnimationFrame(updateScale);});academicToggle.setAttribute('aria-pressed','false');work.append(academicPanel);
  function existing(group,name){return [...group.querySelectorAll('button')].find(b=>b.textContent===name||b.getAttribute('aria-label')===name);}
  const proxy=(label,original)=>{const b=button(label,()=>original?.click());b.addEventListener('mousedown',event=>event.preventDefault());b.disabled=!original;return {b,original};};
  const shortcuts=[];
  for(const [heading,labels] of [['Mathematics',['Insert inline equation','Insert display equation','Edit selected equation']],['Structure',['Insert academic block','Insert cross-reference']],['Sources',['Research sources','Insert citation','Edit citation']]]){
   const section=el('section');section.append(el('h3',heading));for(const label of labels){const item=proxy(label,existing(refs,label));item.b.setAttribute('aria-label','Academic: '+label);section.append(item.b);shortcuts.push(item);}academicPanel.append(section);
  }
  // Read a native selection only when both endpoints belong to this editor.
  // ProseMirror can update its selection asynchronously after a layout decoration.
  function nativeTextSelection(){
   if(!editor||!active)return null;
   const n=doc.getSelection();
   if(!n||n.isCollapsed||!n.anchorNode||!n.focusNode||!editor.view.dom.contains(n.anchorNode)||!editor.view.dom.contains(n.focusNode))return null;
   try{
    const state=editor.state,anchor=editor.view.posAtDOM(n.anchorNode,n.anchorOffset),head=editor.view.posAtDOM(n.focusNode,n.focusOffset);
    if(anchor===head)return null;
    const selection=TextSelection.between(state.doc.resolve(anchor),state.doc.resolve(head));
    return !selection.empty&&selection instanceof TextSelection?selection:null;
   }catch{return null;}
  }
  const contextual=el('div');contextual.className='office-contextual';contextual.hidden=true;contextual.setAttribute('role','group');contextual.setAttribute('aria-label','Contextual editing');
  const contextLabel=el('span');contextLabel.className='office-context-label';contextual.append(contextLabel);const contextCommands=[];
  const textActions=[['Bold',cmd('Bold')],['Italic',cmd('Italic')],['Underline',cmd('Underline')],['Link',existing(insert,'Link')]];
  const tableActions=['Add row','Add column','Merge cells','Split cell','Delete row','Delete column'].map(n=>[n,existing(table,n)]);
  const imageActions=[['Edit image',existing(insert,'Edit selected image')]];
  for(const [kind,actions] of [['text',textActions],['table',tableActions],['image',imageActions]])for(const [label,original] of actions){const item=proxy(label,original);
   if(kind==='text')item.b.addEventListener('click',()=>{const native=nativeTextSelection();if(native&&editor&&!native.eq(editor.state.selection))editor.view.dispatch(editor.state.tr.setSelection(native).setMeta('addToHistory',false));},{capture:true});
   item.b.setAttribute('aria-label','Context: '+label);item.kind=kind;contextCommands.push(item);contextual.append(item.b);}
  contextual.addEventListener('mousedown',event=>{if(event.target.closest('button'))event.preventDefault();});panel.append(contextual);
  let scale=1;
  function updateScale(){
   if(!active||!editor)return;
   const base=layout??DEFAULT_LAYOUT,sections=editor.state.doc.toJSON().content.filter(n=>n.type==='officeSectionBreak').map(n=>validateSection(n.attrs).layout),width=Math.max(pageWidth(base),...sections.map(pageWidth))*96/25.4;
   const available=Math.max(180,frame.clientWidth-48);
   const next=zoom.value==='fit'?Math.min(1.5,available/width):Number(zoom.value);
   if(!Number.isFinite(next)||next<=0)return;
   const explicit=zoom.value!=='1'&&window.innerWidth>850,changed=Math.abs(next-scale)>0.00001||host.classList.contains('office-explicit-zoom')!==explicit;scale=next;frame.style.setProperty('--office-view-scale',String(next));host.classList.toggle('office-explicit-zoom',explicit);
   if(changed&&editor&&!composing)editor.view.dispatch(editor.state.tr.setMeta('officeLayoutRefresh',true).setMeta('addToHistory',false));
   updateRuler();workspaceRefresh();
  }
  function updateRuler(){
   if(!editor)return;const base=layout??DEFAULT_LAYOUT,wide=pageWidth(base);let mixed=false;editor.state.doc.forEach(n=>{if(n.type.name==='officeSectionBreak')mixed=true;});
   ruler.classList.toggle('office-ruler-unavailable',page.mode!=='pages'||mixed);
   marginHandle.disabled=blocked||composing||mixed||page.mode!=='pages';marginHandle.value=String(supportedMargins.indexOf(base.margin));
   ruler.style.setProperty('--ruler-margin',String(base.margin/wide*100)+'%');marginLabel.textContent=base.margin+' mm margins';
   const signature=String(wide);if(ticks.dataset.width!==signature){ticks.dataset.width=signature;ticks.replaceChildren();for(let mm=0;mm<=wide;mm+=10){const mark=el('span',mm%20===0?String(mm/10):'');mark.style.left=(mm/wide*100)+'%';mark.className=mm%20===0?'major':'minor';ticks.append(mark);}}
  }
  function applyRulerMargin(){if(!editor||marginHandle.disabled)return;const v=supportedMargins[Number(marginHandle.value)];if(!v)return;margins.value=String(v);pageChange('margin',v);sync();}
  marginHandle.addEventListener('input',()=>{const v=supportedMargins[Number(marginHandle.value)];marginLabel.textContent=v+' mm margins';ruler.style.setProperty('--ruler-margin',String(v/pageWidth(layout??DEFAULT_LAYOUT)*100)+'%');});
  marginHandle.addEventListener('change',applyRulerMargin);
  zoom.addEventListener('change',updateScale);
  const viewportObserver=typeof ResizeObserver!=='undefined'?new ResizeObserver(()=>{if(active&&zoom.value==='fit')updateScale();}):null;viewportObserver?.observe(frame);
  window.addEventListener('resize',()=>{if(active)updateScale();});
  function updateContext(){
   if(!editor||!active||blocked||composing||doc.querySelector('dialog[open]')||menuBar.querySelector('details[open]')){contextual.hidden=true;return;}
   const current=editor.state.selection,native=nativeTextSelection();
   const s=native??current;
   const kind=current instanceof NodeSelection&&current.node.type.name==='officeImage'?'image':editor.isActive('table')?'table':!s.empty&&!(s instanceof NodeSelection)?'text':'';
   contextual.hidden=!kind;if(!kind)return;
   contextLabel.textContent=kind==='table'?'Table':kind==='image'?'Image':'Selection';
   for(const item of contextCommands){item.b.hidden=item.kind!==kind;item.b.disabled=!item.original||item.original.disabled||item.original.hidden;if(item.original?.hasAttribute('aria-pressed'))item.b.setAttribute('aria-pressed',item.original.getAttribute('aria-pressed'));}
   // The selection may sit underneath the sticky ribbon after automatic scroll.
   // Anchor to the viewport when its exact rectangle is outside the usable area.
   let pos;try{pos=editor.view.coordsAtPos(s.from);}catch{pos=editor.view.dom.getBoundingClientRect();}
   const bounds=contextual.getBoundingClientRect(),ribbonBounds=ribbon.getBoundingClientRect();
   const minTop=Math.max(8,Math.min(window.innerHeight-bounds.height-8,ribbonBounds.bottom+4));
   const x=Math.max(8,Math.min(window.innerWidth-bounds.width-8,pos.left));
   const y=pos.top-bounds.height-10>=minTop?pos.top-bounds.height-10:pos.bottom+12;
   contextual.style.left=x+'px';contextual.style.top=Math.max(minTop,Math.min(window.innerHeight-bounds.height-8,y))+'px';
  }
  let contextFrame=0;
  function scheduleContext(){if(contextFrame)return;contextFrame=requestAnimationFrame(()=>{contextFrame=0;if(active&&editor)updateContext();});}
  window.addEventListener('scroll',scheduleContext,{passive:true,capture:true});
  doc.addEventListener('selectionchange',scheduleContext);
  host.addEventListener('keyup',scheduleContext);
  host.addEventListener('pointerup',scheduleContext);
  window.addEventListener('resize',scheduleContext);
  const onWorkspaceRefresh=()=>{
   if(!editor||!active)return;updateRuler();scheduleContext();
   for(const {b,original} of shortcuts)b.disabled=!original||original.disabled||original.hidden;
   if(!academicPanel.hidden){const json=editor.getJSON();const text=equationInventory(json).length+' equations · '+academicIndex(json).size+' labelled structures · '+researchSources(editor).length+' sources';if(academicSummary.textContent!==text)academicSummary.textContent=text;}
  };
  workspaceRefresh=onWorkspaceRefresh;
  const findDialog=el('dialog');findDialog.className='office-equation-dialog office-find-dialog';findDialog.setAttribute('aria-label','Find and replace');const query=el('input'),replacement=el('input');query.setAttribute('aria-label','Find query');replacement.setAttribute('aria-label','Replacement text');query.maxLength=2000;replacement.maxLength=2000;const result=el('p');result.setAttribute('aria-live','polite');const findHeading=el('h2','Find and replace');const replaceField=el('label','Replace with');replaceField.append(replacement);const queryField=el('label','Find');queryField.append(query);
  function hits(){
   const q=query.value,found=[];if(!q||!editor)return found;
   editor.state.doc.descendants((n,pos)=>{
    if(!n.isTextblock)return;
    let text='',start=0,runs=[];
    function flush(){
     let i=0,r=0;while((i=text.indexOf(q,i))>=0){
      const end=i+q.length;while(r<runs.length&&runs[r].end<=i)r++;
      let marks=runs[r]?.marks??[];
      for(let j=r+1;j<runs.length&&runs[j].start<end;j++)marks=marks.filter(m=>runs[j].marks.some(x=>x.eq(m)));
      found.push({from:start+i,to:start+end,marks});i=end;
     }
     text='';runs=[];
    }
    n.forEach((child,off)=>{
     // Marks split otherwise adjacent text into multiple nodes. Inline objects,
     // hard breaks and paragraph boundaries must never become replaceable text.
     if(!child.isText){flush();return;}
     if(!text)start=pos+1+off;
     runs.push({start:text.length,end:text.length+child.text.length,marks:child.marks});text+=child.text;
    });flush();return false;
   });return found;
  }
  function report(){const n=hits().length;result.textContent=query.value?n+' match'+(n===1?'':'es'):'Enter text to search';}
  const findNext=button('Find next match',()=>{const matches=hits();if(!matches.length){report();return;}const hit=matches.find(x=>x.from>=editor.state.selection.to)??matches[0];findDialog.close();editor.chain().focus().setTextSelection(hit).scrollIntoView().run();});
  function replaceMatches(matches){
   if(!editor||blocked||composing)return;
   if(matches.length>10000){result.textContent='More than 10,000 replacements. Use a more specific query or replace individually.';return;}
   try{
    const tr=editor.state.tr;
    for(const hit of [...matches].reverse()){
     // Preserve exactly the formatting common to all characters being replaced;
     // never extend a partial hyperlink or character-style identity.
     if(replacement.value)tr.replaceWith(hit.from,hit.to,editor.schema.text(replacement.value,hit.marks));else tr.delete(hit.from,hit.to);
    }
    tr.doc.check();checkRich(snapshot(tr.doc.toJSON()));editor.view.dispatch(tr);report();note.textContent='Replaced '+matches.length+' occurrence(s).';
   }catch(e){result.textContent=e.message;}
  }
  const replaceNext=button('Replace next match',()=>{if(!editor||blocked||composing)return;const matches=hits();if(!matches.length){report();return;}const sel=editor.state.selection,hit=matches.find(x=>x.from===sel.from&&x.to===sel.to)??matches.find(x=>x.from>=sel.to)??matches[0];replaceMatches([hit]);});
  const replaceAll=button('Replace all matches',()=>{if(!editor||blocked||composing)return;const matches=hits();if(!matches.length){report();return;}if(matches.length>10000){result.textContent='More than 10,000 replacements. Use a more specific query or replace individually.';return;}if(!window.confirm('Replace '+matches.length+' matching text occurrence(s)?'))return;replaceMatches(matches);});
  const closeFind=button('Close',()=>findDialog.close());findDialog.append(findHeading,queryField,replaceField,el('p','Search crosses formatting runs within a paragraph, not inline objects or paragraph boundaries. Replacements retain shared formatting.'),result,findNext,replaceNext,replaceAll,closeFind);panel.append(findDialog);query.addEventListener('input',report);
  function openFind(withReplace){if(!editor||!active||blocked||composing)return;replaceField.hidden=!withReplace;replaceNext.hidden=!withReplace;replaceAll.hidden=!withReplace;report();findDialog.showModal();query.focus();}
  const findPanelButton=button('Find & replace',()=>openFind(true));findPanelButton.setAttribute('aria-label','Open find and replace');
  doc.addEventListener('keydown',event=>{if(!active)return;if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='f'&&!findDialog.open){event.preventDefault();openFind(false);}else if(event.key==='Escape'&&doc.body.classList.contains('office-focus-mode')&&!doc.querySelector('dialog[open]'))focusToggle.click();});
  // Read-only deterministic inspection of the supported guest schema.
  const doctorDialog=el('dialog');doctorDialog.className='office-equation-dialog office-doctor-dialog';doctorDialog.setAttribute('aria-label','Document Doctor');
  const doctorSummary=el('p');doctorSummary.setAttribute('aria-live','polite');const doctorIssues=el('div');doctorIssues.className='office-doctor-issues';
  function refreshDoctor(){
   if(!editor||!active||blocked||composing)return;
   const source=snapshot(editor.getJSON()),report=inspectGuestDocument(source);
   doctorSummary.textContent=report.errors+' error'+(report.errors===1?'':'s')+' · '+report.warnings+' warning'+(report.warnings===1?'':'s')+' · '+report.information+' informational';
   doctorIssues.replaceChildren();
   if(!report.issues.length)doctorIssues.append(el('p','No issues found in the supported checks.'));
   for(const item of report.issues){
    const row=el('section');row.className='office-doctor-item';row.dataset.severity=item.severity;row.append(el('small',item.severity.toUpperCase()),el('p',item.message));
    if(item.path?.length)row.append(button('Go to '+item.message,()=>{
     // Dialog is modal; reject a stale snapshot before navigating.
     if(JSON.stringify(snapshot(editor.getJSON()))!==JSON.stringify(source)){refreshDoctor();return;}
     const location=locateNodePath(editor.state.doc,item.path);if(!location){refreshDoctor();return;}
     const {node,pos}=location,state=editor.state;
     const selection=node.isAtom&&NodeSelection.isSelectable(node)?NodeSelection.create(state.doc,pos):Selection.near(state.doc.resolve(pos+(node.isTextblock?1:0)),1);
     doctorDialog.close();editor.view.dispatch(state.tr.setSelection(selection).setMeta('addToHistory',false).scrollIntoView());editor.view.focus();
    }));
    doctorIssues.append(row);
   }
  }
  doctorDialog.append(el('h2','Document Doctor'),el('p','Inspect references, citations, heading levels, image descriptions and duplicate research sources. No document changes are made.'),doctorSummary,doctorIssues,button('Refresh inspection',refreshDoctor),button('Close',()=>doctorDialog.close()));panel.append(doctorDialog);
  const doctorButton=button('Document Doctor',()=>{if(!editor||!active||blocked||composing)return;refreshDoctor();doctorDialog.showModal();});academicPanel.append(doctorButton);
  viewBar.append(zoomLabel,rulerToggle,academicToggle,findPanelButton,focusToggle);
  // Keep the original menu controls available; their command handlers and tests remain valid.
  ribbon.replaceChildren(menuBar,primary,viewBar);

 }
 mode(false);refresh();
 if(rich)enter();
 return {get blocked(){return blocked||composing;},get active(){return active;},get rich(){return rich;}};
}

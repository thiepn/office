import {exportPublication,PUBLICATION_TEMPLATES} from './publication-format.js';
import {exportTypstProject,typstProjectZip} from './v3/typst-export.js';
import {attachPdfDownload} from './v3/pdf-client.js';
export function createPublicationDialog(doc,panel,getSnapshot,getTitle){
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const d=el('dialog');d.className='office-equation-dialog office-research-dialog';d.setAttribute('aria-label','Academic publication');
 const select=el('select');select.setAttribute('aria-label','Publication template');
 for(const [value,t] of Object.entries(PUBLICATION_TEMPLATES)){const o=el('option',t.label);o.value=value;select.append(o);}
 const author=el('input');author.maxLength=200;author.setAttribute('aria-label','Publication author');
 const abstract=el('textarea');abstract.maxLength=4000;abstract.setAttribute('aria-label','Publication abstract');
 const status=el('p');status.setAttribute('aria-live','polite');
 const label=(text,input)=>{const l=el('label',text);l.append(input);return l;};
 const button=(text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',fn);return b;};
 const download=button('Download LaTeX',()=>{
  try{
   const title=getTitle()||'Untitled',result=exportPublication(getSnapshot(),{title,author:author.value,abstract:abstract.value,template:select.value});
   const url=URL.createObjectURL(new Blob([result.tex],{type:'text/plain;charset=utf-8'}));
   const a=el('a');a.href=url;a.download=(title.replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,80)||'office-publication')+'.tex';d.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   status.textContent=result.warnings.length?'Exported with warnings: '+result.warnings.join(' · '):'Standalone LaTeX exported.';
  }catch(e){status.textContent=e.message;}
 });
 const typst=button('Download Typst project ZIP',()=>{
  try{
   const title=getTitle()||'Untitled',project=exportTypstProject(getSnapshot(),{title,author:author.value,abstract:abstract.value,template:select.value});
   const url=URL.createObjectURL(new Blob([typstProjectZip(project)],{type:'application/zip'})),a=el('a');a.href=url;a.download=(title.replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,80)||'office-publication')+'-typst.zip';d.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   status.textContent=project.warnings.length?'Typst project exported with warnings: '+project.warnings.join(' · '):'Self-contained Typst source project exported.';
  }catch(e){status.textContent=e.message;}
 });
 let printMode=false,browserPrint=null;
 const pdf=el('button','Download PDF locally'),cancel=el('button','Cancel PDF compilation');pdf.type=cancel.type='button';
 const job=attachPdfDownload({start:pdf,cancel,status,makeProject:()=>exportTypstProject(getSnapshot(),printMode?{title:getTitle()||'Untitled',printDocument:true}:{title:getTitle()||'Untitled',author:author.value,abstract:abstract.value,template:select.value}),download:bytes=>{
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=el('a');a.href=url;a.download=(getTitle().replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,80)||'office-publication')+'.pdf';d.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }});
 d.addEventListener('close',()=>job.cancel());
 const compilerNotices=el('a','Compiler notices and MPL source');compilerNotices.href='/assets/v3/pdf-runtime/license-typst-compiler.txt';compilerNotices.target='_blank';compilerNotices.rel='noopener noreferrer';
 const compilerSource=el('a','Download option-ext 0.2.0 source');compilerSource.href='/assets/v3/pdf-runtime/source-option-ext-0.2.0.crate';compilerSource.download='option-ext-0.2.0.crate';
 const rustNotices=el('a','Embedded dependency notices');rustNotices.href='/assets/v3/pdf-runtime/license-rust-dependencies.txt';rustNotices.target='_blank';rustNotices.rel='noopener noreferrer';
 const sources=el('details');sources.append(el('summary','Additional locked compiler sources'));for(const filename of ["source-fxhash-0.2.1.crate","source-glidesort-0.1.2.crate","source-seahash-4.1.0.crate","source-krilla-0.6.0.crate","source-krilla-svg-0.3.0.crate"]){const a=el('a',filename.replace(/^source-/,'').replace(/\.crate$/,' source'));a.href='/assets/v3/pdf-runtime/'+filename;a.download=filename.slice(7);const item=el('p');item.append(a);sources.append(item);}
 const licensing=el('p');licensing.append(rustNotices,el('span',' · '),compilerNotices,doc.createTextNode(' · '),compilerSource);
 const heading=el('h2','Academic publication'),templateField=label('Template',select),authorField=label('Author',author),abstractField=label('Abstract (optional)',abstract);
 const info=el('p','Download a complete .tex document. Compile locally twice with XeLaTeX (no shell escape). Download PDF locally uses an isolated browser compiler with packaged fonts. First compilation loads local assets; no document is uploaded. Unsupported content is reported, not omitted. Print / Save PDF remains available.');
 const printInfo=el('p','Generate a print-ready document PDF with native page footnotes and section-specific paper, margins, headers and footers. No added title page or heading numbering. Download the file and print it in your PDF viewer. Font and layout normalization warnings may apply.');
 const fallback=button('Browser print (notes at end)',()=>{const fn=browserPrint;d.close();fn?.();});printInfo.hidden=fallback.hidden=true;
 d.append(heading,templateField,authorField,abstractField,info,printInfo,download,typst,pdf,cancel,fallback,licensing,sources,status,button('Close publication',()=>d.close()));panel.append(d);
 return {open(options={}){try{getSnapshot();printMode=options.printDocument===true;browserPrint=options.browserPrint??null;status.textContent='';
 heading.textContent=printMode?'Print-ready document':'Academic publication';d.setAttribute('aria-label',heading.textContent);
 for(const field of [templateField,authorField,abstractField,info,download,typst])field.hidden=printMode;
 printInfo.hidden=!printMode;fallback.hidden=!printMode||!browserPrint;pdf.textContent=printMode?'Download print-ready PDF':'Download PDF locally';
 d.showModal();(printMode?pdf:select).focus();}catch(e){status.textContent=e.message;}}};
}

// Local manuscript manager. References existing documents; never edits them.
import {exportManuscriptProject} from './manuscript-export.js';
import {typstProjectZip} from './typst-export.js';
import {attachPdfDownload} from './pdf-client.js';
export function mountManuscriptPanel({root,store,download,documentURL}){
 const doc=root.ownerDocument,el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const panel=el('details');panel.className='office-manuscript-panel';panel.append(el('summary','Manuscript projects'));
 const status=el('p');status.setAttribute('aria-live','polite');const list=el('div'),newTitle=el('input');newTitle.maxLength=120;newTitle.placeholder='Manuscript title';newTitle.setAttribute('aria-label','New manuscript title');
 let busy=false,request=0;const pdfJobs=new Set();
 const button=(name,fn)=>{const b=el('button',name);b.type='button';b.addEventListener('click',async()=>{if(busy)return;busy=true;b.disabled=true;try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;b.disabled=false;}});return b;};
 const field=(name,input)=>{const l=el('label',name);input.setAttribute('aria-label',name);l.append(input);return l;};
 const create=button('Create manuscript',async()=>{await store.createProject(newTitle.value.trim());newTitle.value='';await refresh();status.textContent='Manuscript created.';});
 const createRow=el('div');createRow.className='office-manuscript-actions';createRow.append(newTitle,create);
 const compilerNotices=el('a','Compiler notices and MPL source');compilerNotices.href='/assets/v3/pdf-runtime/license-typst-compiler.txt';compilerNotices.target='_blank';compilerNotices.rel='noopener noreferrer';
 const compilerSource=el('a','Download option-ext 0.2.0 source');compilerSource.href='/assets/v3/pdf-runtime/source-option-ext-0.2.0.crate';compilerSource.download='option-ext-0.2.0.crate';
 const rustNotices=el('a','Embedded dependency notices');rustNotices.href='/assets/v3/pdf-runtime/license-rust-dependencies.txt';rustNotices.target='_blank';rustNotices.rel='noopener noreferrer';
 const sources=el('details');sources.append(el('summary','Additional locked compiler sources'));for(const filename of ["source-fxhash-0.2.1.crate","source-glidesort-0.1.2.crate","source-seahash-4.1.0.crate","source-krilla-0.6.0.crate","source-krilla-svg-0.3.0.crate"]){const a=el('a',filename.replace(/^source-/,'').replace(/\.crate$/,' source'));a.href='/assets/v3/pdf-runtime/'+filename;a.download=filename.slice(7);const item=el('p');item.append(a);sources.append(item);}
 const licensing=el('p');licensing.append(rustNotices,el('span',' · '),compilerNotices,el('span',' · '),compilerSource);
 panel.append(el('p','Arrange existing structured documents into an ordered manuscript. Export a reproducible Typst project with a single bibliography and exact source-revision manifest.'),licensing,sources,createRow,status,list);root.append(panel);
 async function refresh(knownRows){
  const seq=++request;if(!panel.open)return;
  try{
   const [projects,rows]=await Promise.all([store.listProjects(),knownRows?Promise.resolve(knownRows):store.list()]);if(seq!==request)return;
   for(const job of pdfJobs)job.cancel();pdfJobs.clear();
   const byId=new Map(rows.map(d=>[d.id,d]));list.replaceChildren();
   if(!projects.length){list.append(el('p','No manuscripts yet.'));return;}
   for(const p of projects){
    const card=el('section');card.className='office-manuscript-card';card.append(el('h3',p.title));
    const title=el('input'),author=el('input'),abstract=el('textarea'),template=el('select');title.value=p.title;title.maxLength=120;author.value=p.author;author.maxLength=200;abstract.value=p.abstract;abstract.maxLength=4000;
    for(const [v,t] of [['article','Article'],['report','Report / thesis'],['notes','Lecture notes']]){const o=el('option',t);o.value=v;template.append(o);}template.value=p.template;
    const metadata=el('div');metadata.className='office-manuscript-fields';metadata.append(field('Manuscript title',title),field('Manuscript author',author),field('Manuscript template',template),field('Manuscript abstract',abstract),button('Save manuscript details',async()=>{await store.saveProject(p.id,p.revision,{title:title.value.trim(),author:author.value,abstract:abstract.value,template:template.value});await refresh();status.textContent='Manuscript details saved.';}));card.append(metadata);
    const chapters=el('ol');
    function changeOrder(ids){return store.saveProject(p.id,p.revision,{chapterIds:ids});}
    p.chapterIds.forEach((id,index)=>{
     const r=byId.get(id),item=el('li'),actions=el('div');actions.className='office-manuscript-actions';
     if(r&&!r.trashed){const link=el('a',r.title);link.href=documentURL(id);item.append(link,el('small',' · revision '+r.revision));}
     else item.append(el('span',(r?.title??id)+' · unavailable'));
     for(const [delta,label] of [[-1,'Move chapter up'],[1,'Move chapter down']]){
      const b=button(label,async()=>{const ids=[...p.chapterIds];[ids[index],ids[index+delta]]=[ids[index+delta],ids[index]];await changeOrder(ids);await refresh();});
      b.setAttribute('aria-label',label+' '+(index+1));b.disabled=index+delta<0||index+delta>=p.chapterIds.length;actions.append(b);
     }
     const remove=button('Remove chapter',async()=>{await changeOrder(p.chapterIds.filter(x=>x!==id));await refresh();});remove.setAttribute('aria-label','Remove chapter '+(index+1));actions.append(remove);item.append(actions);chapters.append(item);
    });card.append(chapters);
    const select=el('select');select.setAttribute('aria-label','Add chapter document');
    for(const r of rows.filter(d=>d.rich&&!d.trashed&&!p.chapterIds.includes(d.id)).sort((a,b)=>a.title.localeCompare(b.title))){const o=el('option',r.title);o.value=r.id;select.append(o);}
    const add=button('Add chapter',async()=>{if(!select.value)throw Error('Choose a structured document.');await changeOrder([...p.chapterIds,select.value]);await refresh();});add.disabled=!select.options.length||p.chapterIds.length>=32;
    const exportButton=button('Export manuscript Typst ZIP',async()=>{const project=await exportManuscriptProject(await store.snapshotProject(p.id));download(p.title+' manuscript',typstProjectZip(project),false,'zip');status.textContent='Manuscript source exported. '+project.warnings.join(' · ');});exportButton.disabled=!p.chapterIds.length;
    const remove=button('Delete manuscript project',async()=>{if(!confirm('Delete only this manuscript project? Its documents will remain unchanged.'))return;await store.deleteProject(p.id,p.revision);await refresh();status.textContent='Manuscript project deleted.';});
    const pdf=el('button','Download manuscript PDF'),cancel=el('button','Cancel manuscript PDF');pdf.type=cancel.type='button';pdf.disabled=!p.chapterIds.length;
    const job=attachPdfDownload({start:pdf,cancel,status,makeProject:async()=>exportManuscriptProject(await store.snapshotProject(p.id)),download:bytes=>download(p.title+' manuscript',bytes,false,'pdf')});pdfJobs.add(job);
    const controls=el('div');controls.className='office-manuscript-actions';controls.append(select,add,exportButton,pdf,cancel,remove);card.append(controls);list.append(card);
   }
  }catch(e){if(seq===request)status.textContent=e.message;}
 }
 panel.addEventListener('toggle',()=>{if(panel.open)refresh();else{request++;for(const job of pdfJobs)job.cancel();}});
 return {refresh};
}

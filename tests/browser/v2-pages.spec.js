import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const editorFor=page=>page.getByRole('textbox',{name:'Visual document'});
async function menu(page,name){await page.locator('.modern-menu summary').filter({hasText:new RegExp('^'+name+'$')}).click();}
async function create(page){await page.setViewportSize({width:1440,height:960});await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();await expect(editorFor(page)).toBeVisible();return editorFor(page);}
test('V2 editable pages, image, header/footer and numbering persist and round-trip through native Word',async({page,browserName},testInfo)=>{
 const editor=await create(page);await editor.fill('FIRST PAGE V2');await expect(page.getByRole('status')).toHaveText('Saved locally');await editor.locator('p').first().click();
 await menu(page,'Insert');await page.getByRole('button',{name:'Page break after block'}).click();await expect(editor.locator('[data-office-page-break]')).toHaveCount(1);
 await page.keyboard.type('SECOND PAGE V2');await expect(editor).toContainText('SECOND PAGE V2');await expect(page.getByRole('status')).toHaveText('Saved locally');
 await menu(page,'File');await page.getByRole('button',{name:'Headers, footers and page numbers'}).click();
 const dialog=page.getByRole('dialog',{name:'Headers and footers'});await dialog.getByLabel('Page header').fill('V2 HEADER');await dialog.getByLabel('Page footer').fill('V2 FOOTER');await dialog.getByLabel('Show page numbers').check();await dialog.getByRole('button',{name:'Apply page settings'}).click();
 const data=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=180;c.height=80;const x=c.getContext('2d');x.fillStyle='#1a73e8';x.fillRect(0,0,180,80);x.fillStyle='white';x.fillRect(12,12,156,56);return c.toDataURL('image/png').split(',')[1];});
 await page.getByLabel('Choose image').setInputFiles({name:'example.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});await expect(editor.locator('img[data-office-image]')).toBeVisible();await expect(page.getByRole('status')).toHaveText('Saved locally');
 await expect(editor.locator('[data-office-layout=gap]')).toHaveCount(1);await expect(editor.locator('.office-page-header').first()).toHaveText('V2 HEADER');await expect(editor.locator('.office-page-number')).toHaveCount(2);
 const url=page.url();await page.reload();expect(page.url()).toBe(url);await expect(editor.locator('img[data-office-image]')).toBeVisible();await expect(editor.locator('[data-office-layout=gap]')).toHaveCount(1);await expect(editor).toContainText('SECOND PAGE V2');await page.screenshot({path:testInfo.outputPath('v2-paged-editor.png'),fullPage:true});
 await menu(page,'File');const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download Word (.docx)'}).click();const download=await pending,wordPath=testInfo.outputPath('v2-paged.docx');await download.saveAs(wordPath);
 await page.getByRole('link',{name:'All documents'}).click();page.once('dialog',d=>d.accept());await page.getByLabel('Choose Word document').setInputFiles(wordPath);await expect(editor.locator('img[data-office-image]')).toBeVisible();await expect(editor.locator('[data-office-page-break]')).toHaveCount(1);await expect(editor.locator('.office-page-header').first()).toHaveText('V2 HEADER');await expect(editor).toContainText('FIRST PAGE V2');await expect(editor).toContainText('SECOND PAGE V2');await expect(page.getByRole('status')).toHaveText('Saved locally');
 if(browserName==='chromium'){await page.evaluate(()=>document.body.classList.add('office-printing'));const path=testInfo.outputPath('v2-paged.pdf');await page.pdf({path,preferCSSPageSize:true,printBackground:true});expect((await readFile(path)).subarray(0,5).toString()).toBe('%PDF-');}
});
test('V2 automatic measured pagination reflows after content edits without persisting layout widgets',async({page},testInfo)=>{
 await page.setViewportSize({width:1440,height:960});await page.goto('/');
 const id=await page.evaluate(async()=>{const {openOffice}=await import('/assets/store.js');const store=await openOffice();const d=await store.add('Automatic pagination','',{version:2,originalMarkdown:'',page:{header:'Automatic page',footer:'',pageNumbers:true,mode:'pages'},content:{type:'doc',content:Array.from({length:55},(_,i)=>({type:'paragraph',content:[{type:'text',text:'Paragraph '+(i+1)+' — Automatic reflow preserves all text and content order.'}]}))}});store.db.close();return d.id;});
 await page.goto('/docs/?id='+id);const editor=editorFor(page);await expect(editor).toBeVisible();await expect.poll(()=>editor.locator('[data-office-layout=gap]').count()).toBeGreaterThan(0);
 const count=await editor.locator('p').count();expect(count).toBe(55);await expect(editor.locator('p').last()).toContainText('Paragraph 55');await page.screenshot({path:testInfo.outputPath('v2-auto-pages.png'),fullPage:true});
 const before=await page.evaluate(async id=>{const {openOffice}=await import('/assets/store.js');const store=await openOffice();const doc=await store.get(id);store.db.close();return doc;},id);expect(before.revision).toBe(0);expect(before.rich.content.content.length).toBe(55);
 await menu(page,'View');await page.getByRole('button',{name:'Pages / Pageless'}).click();await expect(editor.locator('[data-office-layout=gap]')).toHaveCount(0);await expect(page.getByRole('status')).toHaveText('Saved locally');await expect(editor.locator('p')).toHaveCount(55);
});
test('V2 sanitized rich paste retains semantic marks without executing or loading unsafe content',async({page})=>{
 const editor=await create(page);await editor.locator('p').first().click();
 await editor.evaluate(el=>{const data=new DataTransfer();data.setData('text/html','<p><strong>Rich text</strong> <span style="font-size:14pt;color:rgb(18,52,86)">color</span> <a href="javascript:alert(1)">link</a><img src="https://example.test/image.png" onerror="window.officeUnsafe=true"><script>window.officeUnsafe=true</script></p>');const ev=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(ev,'clipboardData',{value:data});el.dispatchEvent(ev);});
 await expect(editor.locator('strong')).toHaveText('Rich text');await expect(editor.locator('span[data-office-color="#123456"]')).toHaveText('color');await expect(editor.locator('img')).toHaveCount(0);await expect(editor.locator('a[href^="javascript:"]')).toHaveCount(0);expect(await page.evaluate(()=>window.officeUnsafe)).toBeUndefined();await expect(page.getByRole('status')).toHaveText('Saved locally');
});
test('V2 library supports template creation, folder assignment, stars and grid filtering',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Lecture notes',exact:true}).click();await expect(editorFor(page).locator('h1').first()).toHaveText('Topic');await page.getByRole('link',{name:'All documents'}).click();
 const row=page.locator('article.doc').filter({hasText:'Lecture notes'});await expect(row).toBeVisible();await row.getByRole('button',{name:'Star document'}).click();await expect(row.getByRole('button',{name:'Remove from starred'})).toBeVisible();await row.locator('summary').click();page.once('dialog',d=>d.accept('University'));await row.getByRole('button',{name:'Move to folder'}).click();await expect(row.locator('.document-folder')).toHaveText('University');await page.getByLabel('Filter by folder').selectOption('#University');await page.getByRole('button',{name:'Starred',exact:true}).click();await page.getByRole('button',{name:'Grid view',exact:true}).click();await expect(page.locator('.document-grid')).toBeVisible();await expect(row).toBeVisible();
});

test('V2 Word roundtrip retains merged table geometry and text',async({page},testInfo)=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {exportWord,importWord}=await import('/assets/word-format.js');
  const {validateStructuredImport}=await import('/assets/structured-bundle.js');
  const p=t=>({type:'paragraph',content:[{type:'text',text:t}]}),c=(t,w=1,h=1)=>({type:'tableCell',attrs:{colspan:w,rowspan:h,colwidth:null},content:[p(t)]});
  const table={type:'table',content:[{type:'tableRow',content:[c('Top',2),c('Vertical',1,2)]},{type:'tableRow',content:[c('Left'),c('Right')]}]};
  const rich={version:2,originalMarkdown:'',page:{header:'',footer:'',pageNumbers:false,mode:'pages'},content:{type:'doc',content:[table]}};
  const bytes=exportWord(rich),back=await importWord(bytes);validateStructuredImport(back,true);
  return {original:table,actual:back.content.content[0],bytes:Array.from(bytes)};
 });expect(result.actual).toEqual(result.original);const {writeFile}=await import('node:fs/promises');await writeFile(testInfo.outputPath('v2-merged-table.docx'),Buffer.from(result.bytes));
});

test('V2 editable footnotes persist, renumber and roundtrip as native Word footnotes',async({page},testInfo)=>{
 const editor=await create(page);await editor.fill('Statement');
 await menu(page,'Insert');page.once('dialog',d=>d.accept('Supporting detail'));await page.getByRole('button',{name:'Insert footnote',exact:true}).click();await expect(editor.locator('[data-office-footnote]')).toHaveText('1');await expect(page.getByRole('region',{name:'Document footnotes'})).toContainText('Supporting detail');
 page.once('dialog',d=>d.accept('Updated note'));await page.getByRole('button',{name:'Edit footnote 1'}).click();await expect(page.getByRole('region',{name:'Document footnotes'})).toContainText('Updated note');await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.reload();await expect(editor.locator('[data-office-footnote]')).toHaveText('1');await expect(page.getByRole('region',{name:'Document footnotes'})).toContainText('Updated note');
 await menu(page,'File');const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download Word (.docx)'}).click();const dl=await pending,path=testInfo.outputPath('v2-footnotes.docx');await dl.saveAs(path);
 await page.getByRole('link',{name:'All documents'}).click();page.once('dialog',d=>d.accept());await page.getByLabel('Choose Word document').setInputFiles(path);await expect(editor.locator('[data-office-footnote]')).toHaveText('1');await expect(page.getByRole('region',{name:'Document footnotes'})).toContainText('Updated note');
});

test('V2 consecutive explicit breaks retain blank pages and all saved content',async({page})=>{
 await page.setViewportSize({width:1440,height:960});await page.goto('/');
 const id=await page.evaluate(async()=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const d=await s.add('Blank pages','',{version:2,originalMarkdown:'',page:{header:'',footer:'',pageNumbers:true,mode:'pages'},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Start'}]},{type:'officePageBreak'},{type:'officePageBreak'},{type:'paragraph',content:[{type:'text',text:'End'}]}]}});s.db.close();return d.id;});
 await page.goto('/docs/?id='+id);const editor=editorFor(page);await expect(editor).toBeVisible();await expect(editor.locator('[data-office-layout=gap]')).toHaveCount(2);await expect(editor.locator('.office-page-number')).toHaveCount(3);await expect(editor.locator('p').first()).toHaveText('Start');await expect(editor.locator('p').last()).toHaveText('End');
});
test('V2 recovers an earlier revision as a separate copy without mutating the original',async({page})=>{
 await page.setViewportSize({width:1440,height:960});await page.goto('/');
 const id=await page.evaluate(async()=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const rich={version:2,originalMarkdown:'',page:{header:'',footer:'',pageNumbers:false,mode:'pages'},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Original revision'}]}]}};const d=await s.add('Recovery','',rich);await s.save(d.id,0,{rich:{...rich,content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Current revision'}]}]}}});s.db.close();return d.id;});
 await page.goto('/docs/?id='+id);await expect(editorFor(page).locator('p').first()).toHaveText('Current revision');await page.locator('.document-info-panel summary').click();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Recover revision 0 as copy'}).click();await expect(page.getByRole('link',{name:'Open recovered document'})).toBeVisible();
 const rows=await page.evaluate(async()=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const rows=await s.list();s.db.close();return rows;});
 expect(rows).toHaveLength(2);const original=rows.find(x=>x.id===id),copy=rows.find(x=>x.id!==id);expect(original.revision).toBe(1);expect(original.history).toHaveLength(1);expect(original.rich.content.content[0].content[0].text).toBe('Current revision');expect(copy.rich.content.content[0].content[0].text).toBe('Original revision');
});


async function verifyZoom(page,editor,{browserName,testInfo,stem,id}){
 const zoom=page.getByLabel('Document zoom');
 const status=page.locator('.office-page-status');
 const readRecord=()=>page.evaluate(async id=>{const {openOffice}=await import('/assets/store.js');const store=await openOffice();try{return await store.get(id);}finally{store.db.close();}},id);
 const baseline=await readRecord(),pageCount=await status.textContent();
 const before=await editor.locator('[data-office-layout="gap"]').count();
 expect(before).toBeGreaterThan(0);
 for(const value of ['1','0.75','1.25']){
  await zoom.selectOption(value);
  await expect.poll(()=>editor.evaluate(e=>Number(getComputedStyle(e.parentElement).zoom))).toBeCloseTo(Number(value),2);
  await expect(status).toHaveText(pageCount);
  await expect(editor.locator('[data-office-layout="gap"]')).toHaveCount(before);
  expect(await readRecord()).toEqual(baseline);
  if(browserName==='chromium'){
   await page.evaluate(()=>{window.print=()=>{};});
   await page.locator('.modern-menu summary').filter({hasText:/^File$/}).click();
   await page.getByRole('button',{name:'Print / Save PDF',exact:true}).click();
   await expect(page.locator('.office-print-surface')).toBeAttached();
   await page.pdf({path:testInfo.outputPath(stem+'-zoom-'+(Number(value)*100)+'.pdf'),preferCSSPageSize:true,printBackground:true});
   await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
   await expect(page.locator('.office-print-surface')).toHaveCount(0);
   await page.locator('.modern-menu summary').filter({hasText:/^File$/}).click();
   const download=page.waitForEvent('download');
   await page.getByRole('button',{name:'Download Word (.docx)',exact:true}).click();
   await (await download).saveAs(testInfo.outputPath(stem+'-zoom-'+(Number(value)*100)+'.docx'));
  }
 }
 await zoom.selectOption('1');await expect(status).toHaveText(pageCount);
}
test('V2 long paragraph flows across physical pages without splitting saved content',async({page,browserName},testInfo)=>{
 await page.setViewportSize({width:1440,height:960});await page.goto('/');
 const value=Array.from({length:260},(_,i)=>'Word '+(i+1)+' continues across the measured page.').join(' ');
 const id=await page.evaluate(async value=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const d=await s.add('Long paragraph','',{version:2,originalMarkdown:'',page:{header:'Long paragraph',footer:'',pageNumbers:true,mode:'pages'},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:value}]}]}});s.db.close();return d.id;},value);
 await page.goto('/docs/?id='+id);const editor=editorFor(page);await expect(editor).toBeVisible();await expect.poll(()=>editor.locator('[data-office-continuation=line]').count()).toBeGreaterThan(0);
 expect(await editor.locator(':scope > p').count()).toBe(1);
 const actual=await editor.locator(':scope > p').evaluate(p=>{const copy=p.cloneNode(true);for(const el of copy.querySelectorAll('[data-office-layout]'))el.remove();return copy.textContent;});expect(actual).toBe(value);
 await editor.locator(':scope > p').click({position:{x:20,y:10}});await page.keyboard.press('Control+Home');await expect.poll(()=>page.evaluate(()=>{const s=window.getSelection();return s?.isCollapsed&&s.anchorNode?.nodeType===3&&s.anchorOffset===0&&s.anchorNode.textContent.startsWith('Word 1');})).toBe(true);await page.keyboard.insertText('START ');await expect(page.getByRole('status')).toHaveText('Saved locally');
 const stored=await page.evaluate(async id=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const d=await s.get(id);s.db.close();return d.rich.content;},id);expect(stored.content).toHaveLength(1);expect(stored.content[0].content.map(x=>x.text).join('')).toBe('START '+value);
 await verifyZoom(page,editor,{browserName,testInfo,stem:'v2-line-pagination',id});
 await page.screenshot({path:testInfo.outputPath('v2-line-pagination.png'),fullPage:true});
 if(browserName==='chromium'){await page.evaluate(()=>document.body.classList.add('office-printing'));await page.pdf({path:testInfo.outputPath('v2-line-pagination.pdf'),preferCSSPageSize:true,printBackground:true});}
});
test('V2 long table splits at row boundaries and repeats header without persisting duplicates',async({page,browserName},testInfo)=>{
 await page.setViewportSize({width:1440,height:960});await page.goto('/');
 const id=await page.evaluate(async()=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const cell=(t,head=false)=>({type:head?'tableHeader':'tableCell',attrs:{colspan:1,rowspan:1,colwidth:null},content:[{type:'paragraph',content:[{type:'text',text:t}]}]});const rows=Array.from({length:46},(_,i)=>({type:'tableRow',content:[cell(i?'Row '+i:'Heading',!i),cell(i?'Data '+i:'Value',!i)]}));const d=await s.add('Long table','',{version:2,originalMarkdown:'',page:{header:'',footer:'',pageNumbers:true,mode:'pages'},content:{type:'doc',content:[{type:'table',content:rows}]}});s.db.close();return d.id;});
 await page.goto('/docs/?id='+id);const editor=editorFor(page);await expect(editor).toBeVisible();await expect.poll(()=>editor.locator('tr.office-layout-row').count()).toBeGreaterThan(0);await expect.poll(()=>editor.locator('.office-repeat-header').count()).toBeGreaterThan(0);
 expect(await editor.locator('.tableWrapper > table > tbody > tr:not(.office-layout-row)').count()).toBe(46);
 const record=await page.evaluate(async id=>{const {openOffice}=await import('/assets/store.js');const s=await openOffice();const d=await s.get(id);s.db.close();return d;},id);expect(record.revision).toBe(0);expect(record.rich.content.content[0].content).toHaveLength(46);
 await verifyZoom(page,editor,{browserName,testInfo,stem:'v2-row-pagination',id});
 await page.screenshot({path:testInfo.outputPath('v2-row-pagination.png'),fullPage:true});
 if(browserName==='chromium'){await page.evaluate(()=>document.body.classList.add('office-printing'));await page.pdf({path:testInfo.outputPath('v2-row-pagination.pdf'),preferCSSPageSize:true,printBackground:true});}
});

test('V2 section-specific layout persists and derives named print pages without storing widgets',async({page,browserName},testInfo)=>{
 const editor=await create(page);await editor.fill('SECTION ONE');await expect(page.getByRole('status')).toHaveText('Saved locally');await editor.locator('p').first().click();
 await menu(page,'Insert');await page.getByRole('button',{name:'Section break after block'}).click();
 const dialog=page.getByRole('dialog',{name:'Section settings'});await dialog.getByLabel('Section paper size').selectOption('Letter');await dialog.getByLabel('Section orientation').selectOption('landscape');await dialog.getByLabel('Section margins').selectOption('25');await dialog.getByLabel('Section header').fill('SECTION TWO HEADER');await dialog.getByLabel('Section footer').fill('SECOND FOOTER');await dialog.getByLabel('Section page numbers').check();await dialog.getByRole('button',{name:'Apply section'}).click();
 await editor.locator(':scope > p').last().click();await page.keyboard.insertText('SECTION TWO');await expect(page.getByRole('status')).toHaveText('Saved locally');await expect(editor.locator('[data-office-section-break]')).toHaveCount(1);
 await expect(editor.locator('[data-office-section=s1]')).toContainText('SECTION TWO');await expect.poll(()=>page.locator('style[data-office-print]').textContent()).toContain('@page officeSection1 { size: Letter landscape; margin: 25mm;');
 await page.reload();await expect(editor.locator('[data-office-section=s1]')).toContainText('SECTION TWO');await expect(editor.locator('[data-office-section-break]')).toHaveCount(1);
 await page.screenshot({path:testInfo.outputPath('v2-section-layout.png'),fullPage:true});
 if(browserName==='chromium'){await page.evaluate(()=>document.body.classList.add('office-printing'));await page.pdf({path:testInfo.outputPath('v2-section-layout.pdf'),preferCSSPageSize:true,printBackground:true});}
});

test('V2 Word interchange preserves section order, geometry and independently reset header/footer',async({page},testInfo)=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {exportWord,importWord}=await import('/assets/word-format.js');const {validateStructuredImport}=await import('/assets/structured-bundle.js');
  const p=text=>({type:'paragraph',content:[{type:'text',text}]}),first={header:'FIRST HEADER',footer:'FIRST FOOTER',pageNumbers:true,mode:'pages'},second={layout:{paper:'Letter',orientation:'landscape',margin:25},page:{header:'SECOND HEADER',footer:'',pageNumbers:false,mode:'pages'}};
  const r={version:2,originalMarkdown:'',layout:{paper:'A4',orientation:'portrait',margin:20},page:first,content:{type:'doc',content:[p('Section one'),{type:'officeSectionBreak',attrs:second},p('Section two')]}};
  const bytes=exportWord(r),back=await importWord(bytes);validateStructuredImport(back,true);return {r,back,bytes:Array.from(bytes)};
 });expect(result.back).toEqual(result.r);const {writeFile}=await import('node:fs/promises');await writeFile(testInfo.outputPath('v2-mixed-sections.docx'),Buffer.from(result.bytes));
});

test('native Word multiline footnote roundtrip preserves exact text and legacy note spacing',async({page},info)=>{
 await page.goto('/');const result=await page.evaluate(async()=>{
  const {exportWord,importWord,readWordPackage,zipStore}=await import('/assets/word-format.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');
  const value='  First line\n\tSecond line\n\nLast line  ',r={version:2,originalMarkdown:'',layout:{paper:'A4',orientation:'portrait',margin:20},page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Reference'},{type:'officeFootnote',attrs:{id:crypto.randomUUID(),text:value}}]}]}};
  const before=JSON.stringify(r),bytes=exportWord(r),back=await importWord(bytes),zip=await readWordPackage(bytes),files={};for(const name of zip.names)files[name]=await zip.get(name,true,true);
  // Reconstruct the previously emitted single text run with its one-space
  // separator. Preserve all original note-body whitespace in that legacy form.
  const xml=new TextDecoder().decode(files['word/footnotes.xml']);files['word/footnotes.xml']=xml.replace(/<w:footnoteRef\/><w:t xml:space="preserve"> <\/w:t><\/w:r><w:r>.*?<\/w:r><\/w:p>/s,'<w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> '+value+'</w:t></w:r></w:p>');
  const old=await importWord(zipStore(files));return {expected:value,actual:back.content.content[0].content[1].attrs.text,legacy:old.content.content[0].content[1].attrs.text,unchanged:JSON.stringify(r)===before,bytes:Array.from(bytes)};
 });expect(result.actual).toBe(result.expected);expect(result.legacy).toBe(result.expected);expect(result.unchanged).toBe(true);
 const {writeFile}=await import('node:fs/promises');await writeFile(info.outputPath('v2-multiline-footnotes.docx'),Buffer.from(result.bytes));
});

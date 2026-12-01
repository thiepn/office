import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {officeTypstFixture} from '../fixtures/v3-office-typst-fixture.mjs';
// Observe both the real download and the final UI outcome. Compilation errors
// must fail with their actual diagnostic rather than only a download timeout.
async function downloadPdf(page,scope,name,statusScope=scope){
 const start=scope.getByRole('button',{name,exact:true});
 const downloaded=page.waitForEvent('download',{timeout:150000});
 const finished=(async()=>{
  await start.click();
  await expect(start).toBeEnabled({timeout:135000});
  const status=statusScope.locator('[aria-live="polite"]').filter({hasText:/PDF exported locally|PDF compilation|Local PDF|publication|compiler|context|error/i});
  // The status locator may be shared with other publication actions. The
  // success assertion remains exact and the retained DOM records any error.
  const snapshot=(await status.allTextContents()).join(' | ');
  await expect(statusScope.getByText(/^PDF exported locally/),snapshot||'PDF completion status').toBeVisible({timeout:5000});
 })();
 const [file]=await Promise.all([downloaded,finished]);return file;
}
test('exact static release downloads actual PDFs and preserves source records',async({page,context},info)=>{
 const external=[],posts=[],errors=[];
 context.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:8011/')&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))external.push(r.url());if(r.method()!=='GET'&&r.method()!=='HEAD')posts.push(r.method());});
 page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{
  const NativeWorker=globalThis.Worker;
  globalThis.officeTestWorkerEvents=[];
  globalThis.Worker=class extends NativeWorker{
   constructor(...args){super(...args);if(String(args[0]).endsWith('/assets/v3/pdf-runtime/worker.js')){this.officeTestCompiler=true;globalThis.officeTestWorkerEvents.push('created');}}
   terminate(){if(this.officeTestCompiler)globalThis.officeTestWorkerEvents.push('terminated');return super.terminate();}
  };
 });
 const home=await page.goto('/');expect(home.headers()['content-security-policy']).toContain("worker-src 'self'");expect(home.headers()['content-security-policy']).not.toContain('wasm-unsafe-eval');
 const worker=await page.request.get('/assets/v3/pdf-runtime/worker.js');expect(worker.ok()).toBeTruthy();expect(worker.headers()['content-security-policy']).toContain("'wasm-unsafe-eval'");expect(worker.headers()['content-security-policy']).toContain("worker-src 'none'");expect(worker.headers()['content-security-policy']).not.toContain("'unsafe-eval'");
 const {a,b,p,before}=await page.evaluate(async rich=>{
  const {openOffice}=await import('/assets/store.js'),{defaultLinkedStyles}=await import('/assets/v3/paragraph-presets.js'),s=await openOffice();
  rich.version=3;rich.content.attrs={officeStyles:defaultLinkedStyles()};
  rich.page.header='OfficeV3PortraitHeader';rich.page.footer='OfficeV3PortraitFooter';
  const section=rich.content.content.find(n=>n.type==='officeSectionBreak');section.attrs.page.header='';section.attrs.page.footer='';
  const table=rich.content.content.find(n=>n.type==='table');table.attrs={...table.attrs,officeBlockStyleId:'table-grid'};
  const theorem=rich.content.content.find(n=>n.type==='academicBlock');theorem.attrs.officeBlockStyleId='theorem';
  const style=rich.content.attrs.officeStyles.styles.find(x=>x.id==='table-grid');style.properties={...style.properties,background:'#f0d9b5',borderColor:'#6e5430',borderWidthPt:1,cellPaddingPt:4};
  const a=await s.add('Direct publication','',rich),second=structuredClone(rich);
  second.content.content.unshift({type:'paragraph',content:[{type:'text',text:'OfficeV3CrossChapter: '},{type:'academicReference',attrs:{targetDocumentId:a.id,targetId:theorem.attrs.id}}]});
  const b=await s.add('Second chapter','',second);
  const p=await s.createProject('Combined manuscript');await s.saveProject(p.id,0,{template:'article',chapterIds:[a.id,b.id]});
  const before=JSON.stringify([await s.get(a.id),await s.get(b.id)]);s.close();return {a:a.id,b:b.id,p:p.id,before};
 },officeTypstFixture);
 await page.goto('/docs/?id='+a);await expect(page.locator('.tiptap[contenteditable=true]')).toBeVisible();
 await page.getByText('File',{exact:true}).click();await page.getByRole('button',{name:'Academic publication',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Academic publication'});await expect(dialog).toBeVisible();
 // Cancellation during initialization, then restart without losing edits.
 // Start and abort in a single browser task, allowing the actual worker
 // to be created before aborting but preventing a fast worker result from
 // winning the race between two Playwright pointer actions.
 await dialog.evaluate(async node=>{
  const buttons=[...node.querySelectorAll('button')],start=buttons.find(b=>b.textContent==='Download PDF locally'),cancel=buttons.find(b=>b.textContent==='Cancel PDF compilation');
  start.click();await Promise.resolve();
  if(!globalThis.officeTestWorkerEvents.includes('created')||cancel.disabled)throw Error('Real PDF worker was not started.');
  cancel.click();
 });
 await expect.poll(()=>page.evaluate(()=>globalThis.officeTestWorkerEvents)).toEqual(['created','terminated']);
 await expect(dialog.getByText('PDF compilation cancelled. Documents are unchanged.')).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Download PDF locally',exact:true})).toBeEnabled();
 const d=await downloadPdf(page,dialog,'Download PDF locally');const path=info.outputPath('v3-direct-office.pdf');await d.saveAs(path);expect((await readFile(path)).subarray(0,5).toString()).toBe('%PDF-');
 await expect(dialog.getByText(/^PDF exported locally/)).toBeVisible();await page.screenshot({path:info.outputPath('v3-direct-office.png')});
 await dialog.getByRole('button',{name:'Close publication'}).click();
 await page.getByText('File',{exact:true}).click();await page.getByRole('button',{name:'Print / Save PDF',exact:true}).click();
 const print=page.getByRole('dialog',{name:'Print-ready document'});await expect(print).toBeVisible();
 const printedFile=await downloadPdf(page,print,'Download print-ready PDF');await printedFile.saveAs(info.outputPath('v3-direct-print-ready.pdf'));
 expect((await readFile(info.outputPath('v3-direct-print-ready.pdf'))).subarray(0,5).toString()).toBe('%PDF-');
 await print.getByRole('button',{name:'Close publication'}).click();await page.goto('/');
 await page.getByText('Manuscript projects',{exact:true}).click();const card=page.locator('.office-manuscript-card');await expect(card.getByRole('heading',{name:'Combined manuscript'})).toBeVisible();
 const m=await downloadPdf(page,card,'Download manuscript PDF',page),mp=info.outputPath('v3-direct-manuscript.pdf');await m.saveAs(mp);expect((await readFile(mp)).subarray(0,5).toString()).toBe('%PDF-');
 await expect(page.getByText(/^PDF exported locally/)).toBeVisible();await page.screenshot({path:info.outputPath('v3-direct-manuscript.png')});
 const after=await page.evaluate(async ({a,b})=>{const {openOffice}=await import('/assets/store.js'),s=await openOffice();const value=JSON.stringify([await s.get(a),await s.get(b)]);s.close();return value;},{a,b});
 expect(after).toBe(before);expect(external).toEqual([]);expect(posts).toEqual([]);expect(errors).toEqual([]);
});

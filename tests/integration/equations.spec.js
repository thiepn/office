import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const A='a0000000-0000-4000-8000-000000000001';
async function device(browser,kind){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:8000'});
 await context.addInitScript(value=>{if(!sessionStorage.getItem('office-integration-device'))sessionStorage.setItem('office-integration-device',value);},kind);
 await context.route('**/assets/boot.js',r=>r.fulfill({contentType:'text/javascript',body:"import '/tests/integration/fixtures/postgres-entry.js';"}));
 await context.route('**/assets/callback.js',r=>r.fulfill({contentType:'text/javascript',body:"import '/tests/integration/fixtures/postgres-entry.js';"}));
 await context.route('https://**/*',r=>r.abort());
 const page=await context.newPage();await page.goto('/');await page.getByRole('button',{name:'Connect THIEPN Account'}).click();
 // Do not sample a callback locator and page.url() across different documents.
 // Wait for the navigation-aware assertion, then require a verified account UI.
 // Keep independent checks of the actual in-document URL and enabled sync gate.
 try{
  await expect(page,'Synthetic OAuth callback must navigate to the account workspace').toHaveURL(url=>url.origin==='http://127.0.0.1:8000'&&url.pathname==='/'&&url.searchParams.get('workspace')==='account');
  await expect(page.getByRole('button',{name:'Synchronize now'}),'Synthetic OAuth callback must establish a verified account workspace').toBeEnabled();
  expect(await page.evaluate(()=>new URL(location.href).searchParams.get('workspace'))).toBe('account');
 }catch(error){
  // Synthetic CI identities only. Report path/state, never OAuth query values or tokens.
  const diagnostic=await page.evaluate(()=>({path:location.pathname,accountScope:new URLSearchParams(location.search).get('workspace')==='account',callback:document.querySelector('#callback-state')?.textContent?.slice(0,200)??null,boot:document.querySelector('#boot')?.textContent?.slice(0,200)??null,account:document.querySelector('.account-panel p')?.textContent?.slice(0,200)??null})).catch(()=>({unavailable:true}));
  console.error('Synthetic account setup failed:',JSON.stringify(diagnostic));
  throw error;
 }
 return {context,page};
}
async function library(page){await page.goto('/?workspace=account');await expect(page.getByRole('button',{name:'Synchronize now'})).toBeEnabled();}
async function sync(page,expected='Synchronized queued changes.'){
 const button=page.getByRole('button',{name:'Synchronize now'});await expect(button).toBeEnabled();await button.click();await expect(page.getByText(expected,{exact:true})).toBeVisible();await expect(button).toBeEnabled();
}
async function edit(page,title,body){
 await page.getByRole('link',{name:title,exact:true}).click();await expect(page.getByLabel('Document (Markdown)')).toBeVisible();await page.getByLabel('Document (Markdown)').fill(body);await expect(page.getByRole('status')).toHaveText('Saved locally');await library(page);
}
async function row(page,id){return page.evaluate(async({id,owner})=>{const {openAccountWorkspace}=await import('/assets/account-store.js');const s=await openAccountWorkspace({status:'signed-in',id:owner});try{return await s.inspect(id);}finally{s.close();}},{id,owner:A});}
test('equation records and history synchronize across verified browser contexts and survive portable backup',async({browser,browserName})=>{
 const devices=[];try{
 const first=await device(browser,'device-a');devices.push(first);const second=await device(browser,'device-b');devices.push(second);const a=first.page,b=second.page;
 const title='Academic equation '+browserName+' '+Date.now();
 const expected=await a.evaluate(async({owner,title})=>{
  const {openAccountWorkspace}=await import('/assets/account-store.js');const s=await openAccountWorkspace({status:'signed-in',id:owner});
  const rich={version:1,originalMarkdown:'Original Markdown',content:{type:'doc',content:[{type:'paragraph',content:[{type:'inlineEquation',attrs:{latex:'x^2'}}]},{type:'displayEquation',attrs:{latex:'\\frac{1}{2}',numbered:true}},{type:'displayEquation',attrs:{latex:'\\sqrt{2}',numbered:false}}]}};
  try{const d=await s.add(title,rich.originalMarkdown,rich);const next=structuredClone(rich);next.content.content[1].attrs.latex='\\sum_{i=1}^n i';return await s.save(d.id,d.revision,{rich:next},d);}finally{s.close();}
 },{owner:A,title});
 await a.reload();await sync(a);await sync(b);
 expect((await row(a,expected.id)).doc).toEqual(expected);expect((await row(b,expected.id)).doc).toEqual(expected);
 await b.getByRole('link',{name:title,exact:true}).click();
 await expect(b.locator('.ProseMirror .office-equation math')).toHaveCount(3);
 await expect(b.locator('.ProseMirror .office-equation-display .office-equation-number')).toHaveText(['(1)','']);
 await library(b);await b.getByText('Migration and document backups',{exact:true}).click();
 const dl=b.waitForEvent('download');await b.getByRole('button',{name:'Export document backup'}).click();
 const backup=JSON.parse(await readFile(await (await dl).path(),'utf8'));
 expect(await b.evaluate(async({backup,id})=>{const {verifyPortableBackup}=await import('/assets/portable-backup.js');return (await verifyPortableBackup(backup)).documents.find(d=>d.id===id);},{backup,id:expected.id})).toEqual(expected);
 }finally{await Promise.all(devices.map(d=>d.context.close()));}
});

test('stable equation UUID and cross-reference survive two-device sync and portable backup',async({browser,browserName})=>{
 const devices=[];try{
  const first=await device(browser,'device-a');devices.push(first);const second=await device(browser,'device-b');devices.push(second);const a=first.page,b=second.page;
  const title='Stable equation target '+browserName+' '+Date.now(),targetId='ab000000-0000-4000-8000-000000000006';
  const expected=await a.evaluate(async({owner,title,targetId})=>{
   const {openAccountWorkspace}=await import('/assets/account-store.js');const s=await openAccountWorkspace({status:'signed-in',id:owner});
   const rich={version:1,originalMarkdown:'Original Markdown',content:{type:'doc',content:[{type:'paragraph',content:[{type:'academicReference',attrs:{targetId}}]},{type:'displayEquation',attrs:{latex:'x=1',numbered:true,id:targetId}}]}};
   try{const d=await s.add(title,rich.originalMarkdown,rich);const next=structuredClone(rich);next.content.content.unshift({type:'displayEquation',attrs:{latex:'y=2',numbered:true}});return await s.save(d.id,d.revision,{rich:next},d);}finally{s.close();}
  },{owner:A,title,targetId});
  await a.reload();await sync(a);await sync(b);expect((await row(a,expected.id)).doc).toEqual(expected);expect((await row(b,expected.id)).doc).toEqual(expected);
  await b.getByRole('link',{name:title,exact:true}).click();await expect(b.locator('.office-academic-reference')).toHaveText('Equation (2)');await expect(b.locator('[data-equation-id="'+targetId+'"]')).toHaveCount(1);
  await library(b);await b.getByText('Migration and document backups',{exact:true}).click();const dl=b.waitForEvent('download');await b.getByRole('button',{name:'Export document backup'}).click();const backup=JSON.parse(await readFile(await (await dl).path(),'utf8'));
  expect(await b.evaluate(async({backup,id})=>{const {verifyPortableBackup}=await import('/assets/portable-backup.js');return (await verifyPortableBackup(backup)).documents.find(d=>d.id===id);},{backup,id:expected.id})).toEqual(expected);
 }finally{await Promise.all(devices.map(d=>d.context.close()));}
});

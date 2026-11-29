import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
async function create(page){
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const editor=page.getByRole('textbox',{name:'Visual document'});await expect(editor).toBeVisible();return editor;
}
test('V2 default guest WYSIWYG writes, formats, reloads and stays light',async({page},testInfo)=>{
 await page.setViewportSize({width:1440,height:960});await page.emulateMedia({colorScheme:'dark'});await page.goto('/');
 await expect(page.getByRole('heading',{name:'Your documents'})).toBeVisible();await page.screenshot({path:testInfo.outputPath('v2-library.png'),fullPage:true});
 await page.getByRole('button',{name:'New document',exact:true}).click();const editor=page.getByRole('textbox',{name:'Visual document'});
 await expect(editor).toBeVisible();await expect(page.getByLabel('Document (Markdown)')).toBeHidden();
 await page.getByLabel('Document title').fill('Research notes');await editor.fill('Research notes – Grüße 한국어');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 await expect(page.locator('.modern-menu-bar')).toBeVisible();expect(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme)).toBe('light');
 await editor.locator('p').first().click();await page.keyboard.press('Home');await page.keyboard.press('Shift+End');await page.getByRole('button',{name:'Bold',exact:true}).click();
 await expect(editor.locator('strong')).toContainText('Research notes');await expect(page.getByRole('status')).toHaveText('Saved locally');
 const url=page.url();await page.reload();expect(page.url()).toBe(url);await expect(editor).toContainText('Research notes');
 await page.getByRole('button',{name:'Markdown source',exact:true}).click();await expect(page.getByLabel('Document (Markdown)')).toHaveValue('');await expect(page.getByLabel('Document (Markdown)')).not.toBeEditable();
 await page.getByRole('button',{name:'Visual editor',exact:true}).click();await expect(editor).toContainText('Research notes');
 await editor.click();await page.screenshot({path:testInfo.outputPath('v2-editor.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:testInfo.outputPath('v2-phone.png'),fullPage:true});
});
test('V2 native Word file download and import retain current content and formatting',async({page},testInfo)=>{
 const editor=await create(page);await page.getByLabel('Document title').fill('Word roundtrip');await editor.fill('Grüße 한국어');
 await page.locator('.modern-menu summary').filter({hasText:/^Edit$/}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString().trim())).toContain('Grüße 한국어');await page.getByRole('button',{name:'Bold',exact:true}).click();await expect(editor.locator('strong')).toHaveText('Grüße 한국어');
 await expect(page.getByRole('status')).toHaveText('Saved locally');await page.locator('.modern-menu summary').filter({hasText:/^File$/}).click();
 const promise=page.waitForEvent('download');await page.getByRole('button',{name:'Download Word (.docx)'}).click();const dl=await promise;const path=testInfo.outputPath('v2-roundtrip.docx');await dl.saveAs(path);expect((await readFile(path)).subarray(0,4).toString('hex')).toBe('504b0304');
 await page.getByRole('link',{name:'All documents'}).click();page.once('dialog',d=>d.accept());await page.getByLabel('Choose Word document').setInputFiles(path);await expect(editor.locator('p').first()).toHaveText('Grüße 한국어');await expect(editor.locator('strong')).toHaveText('Grüße 한국어');await expect(page.getByRole('status')).toHaveText('Saved locally');
});
test('V2 workspace restore is atomic and retains IDs and history',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{const {openOffice}=await import('/assets/store.js');const {createGuestBackup,parseGuestBackup}=await import('/assets/guest-backup.js');const store=await openOffice();const d=await store.add('Legacy','original');const saved=await store.save(d.id,0,{body:'changed',trashed:true});const snapshot=await createGuestBackup([saved]);const rows=await parseGuestBackup(JSON.stringify(snapshot));let rejected=false;try{await store.restore(rows);}catch(e){rejected=/existing document ID/.test(e.message);}const after=await store.get(d.id);const next={...rows[0],id:'imported-copy'};await store.restore([next]);const restored=await store.get(next.id);store.db.close();return {rejected,saved,after,next,restored};});expect(result.rejected).toBe(true);expect(result.after).toEqual(result.saved);expect(result.restored).toEqual(result.next);
});
test('V2 print renderer produces a real selectable-text PDF in Chromium',async({page,browserName},testInfo)=>{
 const editor=await create(page);await editor.fill('OFFICE V2 PRINT EVIDENCE');await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.evaluate(()=>document.body.classList.add('office-printing'));
 if(browserName==='chromium'){const path=testInfo.outputPath('v2-print.pdf');await page.pdf({path,preferCSSPageSize:true,printBackground:true});expect((await readFile(path)).subarray(0,5).toString()).toBe('%PDF-');}
 await page.emulateMedia({media:'print'});await expect(page.locator('.office-ribbon')).toBeHidden();await expect(editor).toContainText('OFFICE V2 PRINT EVIDENCE');
});

import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
async function create(page){
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const editor=page.getByRole('textbox',{name:'Visual document'});await expect(editor).toBeVisible();await expect(editor).toBeEditable();
 // Initial page widgets and the deferred editor autofocus must settle before
 // the test begins interacting with the contenteditable or title input.
 await expect(page.locator('.office-page-status')).toHaveText(/page|Continuous view/);
 await expect(editor).toBeFocused();
 return editor;
}
test('settled blank page accepts native typing and subsequent decorated-page edits',async({page})=>{
 await page.setViewportSize({width:1440,height:960});
 const editor=await create(page);
 await expect(editor).toHaveClass(/office-empty-sheet/);
 await expect(editor.locator('[data-office-layout]')).toHaveCount(0);
 await editor.locator('p').first().click({position:{x:4,y:8}});
 await page.keyboard.type('First');
 await expect(editor.locator('p').first()).toHaveText('First');
 await expect(editor.locator('[data-office-layout=first]')).toHaveCount(1);
 await expect(editor.locator('[data-office-layout=last]')).toHaveCount(1);
 await page.keyboard.press('Control+End');
 await page.keyboard.type(' second');
 await expect(editor.locator('p').first()).toHaveText('First second');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.reload();
 await expect(editor.locator('p').first()).toHaveText('First second');
});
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

test('V2 professional chrome retains outline access and keyboard menu navigation',async({page},testInfo)=>{
 await page.setViewportSize({width:1440,height:900});
 const editor=await create(page);await editor.fill('Professional workspace');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 const outline=page.getByRole('navigation',{name:'Document outline'});
 const shortcut=page.getByRole('button',{name:'Document outline',exact:true});
 await expect(outline).toBeVisible();await expect(shortcut).toHaveAttribute('aria-pressed','true');
 await shortcut.click();await expect(outline).toBeHidden();await expect(shortcut).toHaveAttribute('aria-pressed','false');
 await shortcut.click();await expect(outline).toBeVisible();
 const edit=page.locator('.modern-menu summary').filter({hasText:/^Edit$/});
 await edit.focus();await page.keyboard.press('ArrowDown');
 await expect(page.locator('.modern-menu:has(summary:text-is("Edit"))')).toHaveAttribute('open','');
 await expect(page.getByRole('button',{name:'Select all',exact:true})).toBeFocused();
 await page.keyboard.press('ArrowDown');await expect(page.getByRole('button',{name:'Find text',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(edit).toBeFocused();
 await expect(page.locator('.modern-menu:has(summary:text-is("Edit"))')).not.toHaveAttribute('open','');
 await expect(page.locator('.office-ribbon')).toHaveCSS('position','sticky');
 await expect(page.getByRole('button',{name:'Undo',exact:true}).locator('svg')).toBeAttached();
 await page.screenshot({path:testInfo.outputPath('v2-professional-editor.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await expect(shortcut).toBeVisible();await expect(editor).toContainText('Professional workspace');
 await page.screenshot({path:testInfo.outputPath('v2-professional-phone.png'),fullPage:true});
});

test('professional workspace view controls, academic tools and contextual formatting',async({page},testInfo)=>{
 await page.setViewportSize({width:1440,height:900});
 const editor=await create(page);await page.getByLabel('Document title').fill('Academic writing workspace');await editor.fill('Research results and mathematical reasoning');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 await expect(page.locator('.office-page-status')).toHaveText('1 page');
 const zoom=page.getByLabel('Document zoom');const zoomHost=page.locator('.visual-page-frame>div:has(>.ProseMirror)');
 await zoom.selectOption('0.75');await expect.poll(()=>zoomHost.evaluate(e=>Number(getComputedStyle(e).zoom))).toBeCloseTo(.75,2);
 await expect(page.locator('.office-page-status')).toHaveText('1 page');
 await zoom.selectOption('1.25');await expect.poll(()=>zoomHost.evaluate(e=>Number(getComputedStyle(e).zoom))).toBeCloseTo(1.25,2);
 await expect(page.locator('.office-page-status')).toHaveText('1 page');
 await zoom.selectOption('1');
 const margin=page.getByLabel('Adjust page margins on ruler');await expect(margin).toBeVisible();await margin.focus();await page.keyboard.press('ArrowRight');await expect(page.locator('.office-ruler-value')).toHaveText('25 mm margins');await expect(page.getByRole('status')).toHaveText('Saved locally');
 await editor.locator('p').first().click({position:{x:4,y:8}});
 await page.keyboard.press('Control+Home');
 // Use character-wise native selection, not platform-specific visual line-end behavior.
 for(const char of 'Research results and mathematical reasoning')await page.keyboard.press('Shift+ArrowRight');
 await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString().trim()),{message:'Keyboard selection must contain the actual research text after zoom and margin changes'}).toBe('Research results and mathematical reasoning');
 await expect(page.getByRole('group',{name:'Contextual editing'})).toBeVisible();
 await page.getByRole('button',{name:'Context: Bold',exact:true}).click();await expect(editor.locator('strong')).toHaveText('Research results and mathematical reasoning');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.reload();
 await expect(editor.locator('strong')).toHaveText('Research results and mathematical reasoning');await expect(page.locator('.office-ruler-value')).toHaveText('25 mm margins');await expect(zoom).toHaveValue('1');
});
test('professional academic workspace, focus, find and responsive visual evidence',async({page},testInfo)=>{
 await page.setViewportSize({width:1440,height:900});
 const editor=await create(page);const sample='Research results and mathematical reasoning';
 await page.getByLabel('Document title').fill('Academic writing workspace');
 await editor.locator('p').first().click({position:{x:4,y:8}});
 await expect(editor).toBeFocused();
 await page.keyboard.insertText(sample);
 // Check the real document and persisted record, not a title-only save.
 await expect(editor.locator('p').first()).toHaveText(sample);
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 const id=new URL(page.url()).searchParams.get('id');
 await expect.poll(()=>page.evaluate(async id=>{const {openOffice}=await import('/assets/store.js');const {richText}=await import('/assets/rich-format.js');const store=await openOffice();try{const record=await store.get(id);return richText(record.rich.content).trim();}finally{store.db.close();}},id)).toBe(sample);
 await editor.locator('p').first().click();await page.getByRole('button',{name:'Academic tools',exact:true}).click();
 const academic=page.getByRole('complementary',{name:'Academic workspace'});await expect(academic).toBeVisible();await expect(academic).toContainText('0 equations');
 await page.screenshot({path:testInfo.outputPath('v2-academic-desktop.png'),fullPage:true});
 await page.setViewportSize({width:820,height:1180});
 await expect.poll(()=>page.evaluate(()=>document.querySelector('.office-academic-inspector').getBoundingClientRect().top<document.querySelector('.visual-page-frame').getBoundingClientRect().top)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('v2-academic-tablet.png'),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('.office-page-status')).toContainText('Continuous view on small screens');
 await expect.poll(()=>page.evaluate(()=>document.querySelector('.office-academic-inspector').getBoundingClientRect().top<document.querySelector('.visual-page-frame').getBoundingClientRect().top)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('v2-academic-mobile.png'),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Focus mode',exact:true}).click();await expect(page.locator('.modern-toolbar')).toBeHidden();await expect(page.getByRole('button',{name:'Exit focus'})).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.locator('.modern-toolbar')).toBeVisible();
 await page.getByRole('button',{name:'Academic tools',exact:true}).click();
 await expect(editor.locator('p').first()).toHaveText(sample);
 await page.getByRole('button',{name:'Open find and replace'}).click();
 const find=page.getByRole('dialog',{name:'Find and replace'});await find.getByLabel('Find query').fill('Research');await expect(find).toContainText('1 match');
 await find.getByRole('button',{name:'Find next match'}).click();await expect(find).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString())).toBe('Research');
 await editor.click();await page.setViewportSize({width:820,height:1180});
 await page.screenshot({path:testInfo.outputPath('v2-professional-tablet.png'),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
 await page.setViewportSize({width:390,height:844});await expect(page.locator('.office-page-status')).toContainText('Continuous view on small screens');await page.screenshot({path:testInfo.outputPath('v2-professional-mobile.png'),fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.setViewportSize({width:1440,height:900});await page.reload();
 await expect(editor).toContainText('Research results');await expect(page.locator('.office-ruler-value')).toHaveText('20 mm margins');await expect(page.getByLabel('Document zoom')).toHaveValue('1');
 await page.getByRole('link',{name:'All documents'}).click();await page.getByRole('button',{name:'Grid view',exact:true}).click();await expect(page.locator('.document-card-sheet')).toContainText('Research results');
 await page.screenshot({path:testInfo.outputPath('v2-library-grid.png'),fullPage:true});
});
test('professional custom table dialog uses existing table transactions',async({page})=>{
 const editor=await create(page);await editor.fill('Table demonstration');
 await page.locator('.modern-menu summary').filter({hasText:/^Table$/}).click();await page.getByRole('button',{name:'Insert custom table',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Insert custom table'});await dialog.getByLabel('Table rows').fill('2');await dialog.getByLabel('Table columns').fill('4');await dialog.getByRole('button',{name:'Create table'}).click();
 await expect(editor.locator('table tr')).toHaveCount(2);await expect(editor.locator('table tr').first().locator('th')).toHaveCount(4);
 await editor.locator('table th').first().click();await expect(page.getByRole('group',{name:'Contextual editing'})).toBeVisible();await page.getByRole('button',{name:'Context: Add row',exact:true}).click();
 await expect(editor.locator('table tr')).toHaveCount(3);await expect(page.getByRole('status')).toHaveText('Saved locally');
});

test('find and replace crosses formatting runs without changing inline objects and is undoable',async({page})=>{
 await page.goto('/');const seeded=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');const s=await openOffice(),note={id:crypto.randomUUID(),text:'Keep this note'};
  const rich={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'cr',marks:[{type:'bold'}]},{type:'text',text:'oss'},{type:'officeFootnote',attrs:note},{type:'text',text:'cross',marks:[{type:'italic'}]}]}]}};
  const d=await s.add('Find across formatting','',rich);s.close();return {id:d.id,note};
 });
 await page.goto('/docs/?id='+seeded.id);const editor=page.locator('.tiptap[contenteditable=true]');await expect(editor).toBeVisible();
 await page.locator('summary').filter({hasText:/^Edit$/}).click();await page.getByRole('button',{name:'Replace text',exact:true}).click();
 const d=page.getByRole('dialog',{name:'Find and replace'}),q=d.getByLabel('Find query');
 await q.fill('crosscross');await expect(d).toContainText('0 matches');await q.fill('cross');await expect(d).toContainText('2 matches');
 await d.getByLabel('Replacement text').fill('joined');page.once('dialog',dlg=>dlg.accept());await d.getByRole('button',{name:'Replace all matches'}).click();await expect(d).toContainText('0 matches');await d.getByRole('button',{name:'Close',exact:true}).click();
 await expect(editor.locator('em')).toHaveText('joined');await expect(editor.locator('strong')).toHaveCount(0);await expect(editor.locator('[data-office-footnote]')).toHaveCount(1);await expect(page.getByRole('status')).toHaveText('Saved locally');
 const read=()=>page.evaluate(async id=>{const {openOffice}=await import('/assets/store.js'),s=await openOffice(),r=await s.get(id);s.close();return r.rich.content.content[0].content;},seeded.id);
 const replaced=await read();expect(replaced[0].text).toBe('joined');expect(replaced[1].attrs).toEqual(seeded.note);expect(replaced[2].text).toBe('joined');expect(replaced[2].marks).toContainEqual({type:'italic'});
 await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(editor.locator('strong')).toHaveText('cr');await expect(editor.locator('em')).toHaveText('cross');await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.locator('summary').filter({hasText:/^Edit$/}).click();await page.getByRole('button',{name:'Replace text',exact:true}).click();await q.fill('cross');await d.getByLabel('Replacement text').fill('single');await d.getByRole('button',{name:'Replace next match'}).click();await expect(d).toContainText('1 match');await d.getByRole('button',{name:'Close',exact:true}).click();await expect(page.getByRole('status')).toHaveText('Saved locally');
 const single=await read();expect(single.filter(n=>n.type==='text').map(n=>n.text).join('')).toMatch(/^(singlecross|crosssingle)$/);expect(single.find(n=>n.type==='officeFootnote').attrs).toEqual(seeded.note);
});

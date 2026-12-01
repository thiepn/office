import {test,expect} from '@playwright/test';
test('linked styles persist and definition changes update all matching paragraphs',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const edit=page.locator('.tiptap[contenteditable=true]');
 await expect(edit).toBeVisible();await edit.click();await page.keyboard.type('Linked one');
 await page.keyboard.press('Enter');await page.keyboard.type('Linked two');await page.keyboard.press('Control+Home');await page.keyboard.press('Control+a');
 await page.getByText('Format',{exact:true}).click();await page.getByRole('button',{name:'Paragraph presets',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Paragraph presets'});
 await dialog.getByLabel('Paragraph preset').selectOption('body');await dialog.getByRole('button',{name:'Apply paragraph preset'}).click();
 await expect(edit.locator('[data-office-style=body]')).toHaveCount(2);
 await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();
 await expect(edit.locator('[data-office-style=body]')).toHaveCount(2);
 await edit.locator('[data-office-style=body]').first().click();
 await page.getByText('Format',{exact:true}).click();await page.getByRole('button',{name:'Paragraph presets',exact:true}).click();
 await dialog.getByLabel('Paragraph preset').selectOption('body');await dialog.getByLabel('Style font size').fill('18');
 await dialog.getByLabel('Style alignment').selectOption('justify');await dialog.getByLabel('Style left indent (pt)').fill('24');await dialog.getByLabel('Style space after (pt)').fill('12');
 await dialog.getByRole('button',{name:'Update linked style'}).click();
 await expect(dialog.getByText('Style updated across linked paragraphs.')).toBeVisible();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(edit.locator('[data-office-style=body] [data-office-size="18"]')).toHaveCount(2);
 await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();
 await expect(edit.locator('[data-office-style=body] [data-office-size="18"]')).toHaveCount(2);
 await expect(edit.locator('[data-office-style=body][data-office-align=justify][data-officeindent="24"][data-officeafter="12"]')).toHaveCount(2);
});

test('page footnotes reserve space, follow explicit page breaks and survive reload',async({page})=>{
 await page.setViewportSize({width:1440,height:1000});
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const edit=page.locator('.tiptap[contenteditable=true]');
 await expect(edit).toBeVisible();await edit.click();await page.keyboard.type('First page reference');
 await page.getByText('Insert',{exact:true}).click();
 page.once('dialog',d=>d.accept('First page note'));
 await page.getByRole('button',{name:'Insert footnote',exact:true}).click();
 await expect(edit.locator('[data-office-page-footnote]')).toHaveText('1. First page note');
 await page.getByText('Insert',{exact:true}).click();
 await page.getByRole('button',{name:'Page break after block',exact:true}).click();
 await edit.locator('p').last().click();await page.keyboard.press('End');await page.keyboard.type('Second page reference');
 await page.getByText('Insert',{exact:true}).click();
 page.once('dialog',d=>d.accept('Second page note'));
 await page.getByRole('button',{name:'Insert footnote',exact:true}).click();
 const first=edit.locator('.office-layout-gap [data-office-page-footnote]');
 const last=edit.locator('.office-layout-last [data-office-page-footnote]');
 await expect(first).toHaveText('1. First page note');
 await expect(last).toHaveText('2. Second page note');
 await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();
 await expect(first).toHaveText('1. First page note');
 await expect(last).toHaveText('2. Second page note');
 await expect(edit.locator('[data-office-footnote]')).toHaveCount(2);
});

test('linked character styles persist and propagate without changing unrelated text',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const edit=page.locator('.tiptap[contenteditable=true]');await expect(edit).toBeVisible();await edit.click();
 await page.keyboard.type('Linked text');await page.keyboard.press('Control+a');
 await page.getByText('Format',{exact:true}).click();await page.getByRole('button',{name:'Character styles',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Character styles'});
 await dialog.getByLabel('Character style',{exact:true}).selectOption('emphasis');await dialog.getByRole('button',{name:'Apply character style',exact:true}).click();
 const linked=edit.locator('[data-office-character-style=emphasis]');await expect(linked).toHaveText('Linked text');await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();
 await expect(linked).toHaveText('Linked text');await linked.click();
 await page.getByText('Format',{exact:true}).click();await page.getByRole('button',{name:'Character styles',exact:true}).click();
 await dialog.getByLabel('Character style size').fill('18');await dialog.getByLabel('Character style bold').check();
 await dialog.getByRole('button',{name:'Update character style',exact:true}).click();await expect(dialog.getByText('Character style updated.')).toBeVisible();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(edit.locator('[data-office-size="18"]')).toHaveText('Linked text');await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();
 await expect(linked).toHaveText('Linked text');await expect(edit.locator('[data-office-size="18"]')).toHaveText('Linked text');
});

test('linked table and academic styles render, update and persist',async({page})=>{
 await page.goto('/');const id=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js'),{defaultLinkedStyles}=await import('/assets/v3/paragraph-presets.js');
  const store=await openOffice(),p=t=>({type:'paragraph',content:[{type:'text',text:t}]});
  const rich={version:3,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',attrs:{officeStyles:defaultLinkedStyles()},content:[{type:'table',attrs:{officeBlockStyleId:'table-grid'},content:[{type:'tableRow',content:[{type:'tableCell',content:[p('Styled cell')]}]}]},{type:'academicBlock',attrs:{id:crypto.randomUUID(),kind:'theorem',label:'stable',officeBlockStyleId:'theorem'},content:[p('Styled proof')]}]}};
  const record=await store.add('Linked block fixture','',rich);store.close();return record.id;
 });
 await page.goto('/docs/?id='+id);const edit=page.locator('.tiptap[contenteditable=true]');
 const table=edit.locator('[data-office-block-style=table-grid]'),theorem=edit.locator('[data-office-block-style=theorem]');
 await expect(table).toContainText('Styled cell');await expect(theorem).toContainText('Styled proof');
 await edit.getByText('Styled cell',{exact:true}).click();
 await page.getByText('Format',{exact:true}).click();await page.getByRole('button',{name:'Table styles',exact:true}).click();const d=page.getByRole('dialog',{name:'Table styles'});
 await d.getByLabel('Block background').fill('#f0d9b5');await d.getByRole('button',{name:'Update block style'}).click();await expect(d.getByText('Linked block style updated.')).toBeVisible();await d.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(table.locator('td')).toHaveCSS('background-color','rgb(240, 217, 181)');await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();await expect(table.locator('td')).toHaveCSS('background-color','rgb(240, 217, 181)');await expect(theorem).toContainText('Theorem 1');
});

test('linked Word table styles roundtrip identity and resolved appearance without altering the source',async({page},info)=>{
 await page.goto('/');const result=await page.evaluate(async()=>{
  const {exportWord,importWord}=await import('/assets/word-format.js'),{defaultLinkedStyles,blockStylePreset}=await import('/assets/v3/paragraph-presets.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js'),{validateStructuredImport}=await import('/assets/structured-bundle.js');
  const registry=defaultLinkedStyles(),style=registry.styles.find(s=>s.id==='table-grid');style.properties={font:'sans',sizePt:12,color:'#302010',background:'#f0d9b5',borderColor:'#6e5430',borderWidthPt:1,cellPaddingPt:6};
  const cell=text=>({type:'tableCell',attrs:{colspan:1,rowspan:1,colwidth:null},content:[{type:'paragraph',content:[{type:'text',text,marks:[{type:'bold'}]}]}]});
  const table={type:'table',attrs:{officeBlockStyleId:'table-grid'},content:[{type:'tableRow',content:[cell('One'),cell('Two')]}]};
  const r={version:3,originalMarkdown:'',layout:{paper:'A4',orientation:'portrait',margin:20},page:{...PAGE_DEFAULTS},content:{type:'doc',attrs:{officeStyles:registry},content:[table,structuredClone(table)]}};
  const before=JSON.stringify(r),bytes=exportWord(r),back=await importWord(bytes);validateStructuredImport(back,true);
  return {unchanged:JSON.stringify(r)===before,version:back.version,stylesEqual:JSON.stringify(blockStylePreset('table','table-grid',registry))===JSON.stringify(blockStylePreset('table','table-grid',back.content.attrs.officeStyles)),properties: blockStylePreset('table','table-grid',back.content.attrs.officeStyles),tables:back.content.content,expected:r.content.content,bytes:Array.from(bytes)};
 });expect(result.unchanged).toBe(true);expect(result.version).toBe(3);expect(result.properties).toEqual({font:'sans',sizePt:12,color:'#302010',background:'#f0d9b5',borderColor:'#6e5430',borderWidthPt:1,cellPaddingPt:6});expect(result.tables).toEqual(result.expected);
 const {writeFile}=await import('node:fs/promises');await writeFile(info.outputPath('v2-linked-table-style.docx'),Buffer.from(result.bytes));
});

test('Word linked paragraph and character styles retain names, geometry, overrides and editable links',async({page},info)=>{
 await page.goto('/');const result=await page.evaluate(async()=>{
  const {exportWord,importWord}=await import('/assets/word-format.js'),{defaultLinkedStyles,paragraphPreset,characterPreset}=await import('/assets/v3/paragraph-presets.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js'),{validateStructuredImport}=await import('/assets/structured-bundle.js');
  const registry=defaultLinkedStyles(),preset=paragraphPreset('heading-1',registry);
  registry.styles.find(s=>s.id==='emphasis').properties={italic:true,bold:true,color:'#123456'};
  const r={version:3,originalMarkdown:'',layout:{paper:'A4',orientation:'portrait',margin:20},page:{...PAGE_DEFAULTS},content:{type:'doc',attrs:{officeStyles:registry},content:[{type:'heading',attrs:{level:1,officeStyleId:'heading-1',...preset.attrs,officeAfter:18},content:[{type:'text',text:'Heading ',marks:[{type:'bold'},{type:'typography',attrs:preset.typography}]},{type:'text',text:'override',marks:[{type:'typography',attrs:{font:'sans',size:15,color:'#654321'}},{type:'officeCharacterStyle',attrs:{id:'emphasis'}}]}]}]}};
  const before=JSON.stringify(r),bytes=exportWord(r),back=await importWord(bytes);validateStructuredImport(back,true);const p=back.content.content[0];
  return {unchanged:JSON.stringify(r)===before,version:back.version,attrs:p.attrs,expected:r.content.content[0].attrs,first:p.content[0],second:p.content[1],preset:paragraphPreset('heading-1',back.content.attrs.officeStyles),originalPreset:preset,character:characterPreset('emphasis',back.content.attrs.officeStyles),bytes:Array.from(bytes)};
 });expect(result.unchanged).toBe(true);expect(result.version).toBe(3);expect(result.attrs).toEqual(result.expected);expect(result.preset).toEqual(result.originalPreset);expect(result.character).toEqual({italic:true,bold:true,color:'#123456'});expect(result.first.text).toBe('Heading ');expect(result.first.marks).toContainEqual({type:'bold'});expect(result.second.text).toBe('override');expect(result.second.marks).toContainEqual({type:'typography',attrs:{font:'sans',size:15,color:'#654321'}});expect(result.second.marks).toContainEqual({type:'officeCharacterStyle',attrs:{id:'emphasis'}});expect(result.second.marks.some(m=>['italic','bold'].includes(m.type))).toBe(false);
 const {writeFile}=await import('node:fs/promises');await writeFile(info.outputPath('v2-linked-text-styles.docx'),Buffer.from(result.bytes));
});

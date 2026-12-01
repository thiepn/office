import {test,expect} from '@playwright/test';
async function openFixture(page,kind){
 await page.setViewportSize({width:1600,height:1000});await page.goto('/');
 const data=await page.evaluate(async kind=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');const s=await openOffice();
  const note=text=>({type:'officeFootnote',attrs:{id:crypto.randomUUID(),text}});
  const para=(...content)=>({type:'paragraph',content});
  const txt=text=>({type:'text',text});
  const first=note('Reference on the opening page');
  const second=note('Reference on the closing page');
  let content,notes;
  if(kind==='fragment'){
   content=[para(txt('Opening reference '),first,txt(' '+('Measured academic prose with predictable word boundaries. '.repeat(190))+' Closing reference '),second,txt(' closing.'))];notes=[first,second];
  }else{
   const long=note(Array.from({length:115},(_,i)=>'Note '+String(i).padStart(3,'0')+'\n').join('')+'End of note.');
   const section={type:'officeSectionBreak',attrs:{layout:{paper:'Letter',orientation:'landscape',margin:30},page:{...PAGE_DEFAULTS,header:'Landscape header',footer:'Landscape footer',pageNumbers:true}}};
   content=[para(txt('Portrait reference '),first),section,para(txt('Landscape reference '),long)];notes=[first,long];
  }
  const rich={version:2,originalMarkdown:'',layout:{paper:'A4',orientation:'portrait',margin:20},page:{...PAGE_DEFAULTS,header:'Portrait header',footer:'Portrait footer',pageNumbers:true},content:{type:'doc',content}};
  const record=await s.add('Measured note fixture','',rich);s.close();return {id:record.id,notes:notes.map(n=>n.attrs)};
 },kind);
 await page.goto('/docs/?id='+encodeURIComponent(data.id));const edit=page.locator('.tiptap[contenteditable=true]');await expect(edit).toBeVisible();return {edit,...data};
}
test('long note-bearing paragraph splits while retaining references on their measured pages',async({page},info)=>{
 const {edit,notes}=await openFixture(page,'fragment');
 const first=edit.locator('[data-office-page-footnote="'+notes[0].id+'"]'),second=edit.locator('[data-office-page-footnote="'+notes[1].id+'"]');
 await expect(first).toHaveCount(1);await expect(second).toHaveCount(1);
 await expect(edit.locator('.office-layout-gap.office-continuation-line').first()).toBeVisible();
 const groups=await edit.locator('.office-layout-widget').evaluateAll(widgets=>widgets.map(w=>[...w.querySelectorAll('[data-office-page-footnote]')].map(n=>n.dataset.officePageFootnote)));
 expect(groups.findIndex(x=>x.includes(notes[0].id))).toBeLessThan(groups.findIndex(x=>x.includes(notes[1].id)));
 await expect(edit.locator('p')).toHaveCount(1);await page.reload();await expect(first).toHaveCount(1);await expect(second).toHaveCount(1);await expect(edit.locator('p')).toHaveCount(1);
 await edit.screenshot({path:info.outputPath('v3-footnote-fragment.png')});
});
test('long note continuation preserves all text and mixed-section header geometry',async({page},info)=>{
 const {edit,notes}=await openFixture(page,'continuation');
 const parts=edit.locator('[data-office-page-footnote="'+notes[1].id+'"]');
 await expect(parts.nth(1)).toBeAttached();
 const text=(await parts.allTextContents()).map(s=>s.replace(/^2(?: \(continued\))?\. /,'')).join('');
 expect(text).toBe(notes[1].text);
 const portrait=edit.locator('.office-page-header').filter({hasText:'Portrait header'}).first(),landscape=edit.locator('.office-page-header').filter({hasText:'Landscape header'}).first();
 await expect(portrait).toBeAttached();await expect(landscape).toBeAttached();
 expect(await landscape.evaluate(e=>e.getBoundingClientRect().width)).toBeGreaterThan(await portrait.evaluate(e=>e.getBoundingClientRect().width));
 await expect(edit.locator('[data-office-footnote]')).toHaveCount(2);
 await page.reload();await expect(parts.nth(1)).toBeAttached();expect((await parts.allTextContents()).map(s=>s.replace(/^2(?: \(continued\))?\. /,'')).join('')).toBe(notes[1].text);
 await edit.screenshot({path:info.outputPath('v3-footnote-continuation.png')});
});

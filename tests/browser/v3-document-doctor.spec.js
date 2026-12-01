import {test,expect} from '@playwright/test';
test('guest Document Doctor identifies an unresolved reference and navigates without content mutation',async({page})=>{
 await page.goto('/');
 const id=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js');
  const {PAGE_DEFAULTS}=await import('/assets/page-format.js');
  const db=await openOffice();
  const record=await db.add('Doctor fixture','',{version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Unresolved '},{type:'academicReference',attrs:{targetId:'11111111-1111-4111-8111-111111111111'}}]}]}});
  db.db.close();return record.id;
 });
 await page.goto('/docs/?id='+id);
 await page.getByRole('button',{name:'Academic tools',exact:true}).click();
 await page.getByRole('button',{name:'Document Doctor',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Document Doctor'});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByText('1 error · 0 warnings · 0 informational')).toBeVisible();
 await expect(dialog.getByText('Unresolved academic reference',{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Go to Unresolved academic reference'}).click();
 await expect(dialog).not.toBeVisible();
 expect(await page.evaluate(async id=>{
  const {openOffice}=await import('/assets/store.js');const db=await openOffice();const record=await db.get(id);db.db.close();return {revision:record.revision,target:record.rich.content.content[0].content[1].attrs.targetId};
 },id)).toEqual({revision:0,target:'11111111-1111-4111-8111-111111111111'});
});

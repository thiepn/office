import {test,expect} from '@playwright/test';
test('workspace source library reuses a saved source in another document and archives it',async({page})=>{
 await page.goto('/');
 const ids=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');const s=await openOffice();
  const source={id:'11111111-1111-4111-8111-111111111111',key:'research',type:'book',fields:{title:'Reusable research source'}};
  const rich=content=>({version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content}});
  const a=await s.add('Source document','',rich([{type:'paragraph'},{type:'researchCatalog',attrs:{sources:[source]}}]));
  const b=await s.add('Target document','',rich([{type:'paragraph'}]));s.close();return {a:a.id,b:b.id};
 });
 async function open(id){
  await page.goto('/docs/?id='+id);await expect(page.locator('.tiptap[contenteditable=true]')).toBeVisible();
  await page.locator('.modern-menu-bar').getByText('References',{exact:true}).click();
  await page.locator('.modern-menu[open]').getByRole('button',{name:'Research sources',exact:true}).click();
  const d=page.getByRole('dialog',{name:'Research sources'});await d.getByText('Workspace source library',{exact:true}).click();return d;
 }
 let d=await open(ids.a);await d.getByLabel('Research source',{exact:true}).selectOption('11111111-1111-4111-8111-111111111111');
 await d.getByRole('button',{name:'Save selected source to workspace'}).click();await expect(d.getByText('Source saved to workspace.')).toBeVisible();
 d=await open(ids.b);await expect(d.getByLabel('Workspace source',{exact:true}).locator('option')).toHaveCount(1);
 await d.getByLabel('Workspace source',{exact:true}).selectOption({label:'Reusable research source — research'});
 await d.getByRole('button',{name:'Copy workspace source into document'}).click();await expect(d.getByText('Source copied into document.')).toBeVisible();await d.getByRole('button',{name:'Close research dialog'}).click();
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 const result=await page.evaluate(async ids=>{
  const {openOffice}=await import('/assets/store.js'),{openV3Database}=await import('/assets/v3/database.js'),{createWorkspaceArchive,parseWorkspaceArchive}=await import('/assets/v3/workspace-archive.js'),{researchIndex}=await import('/assets/research-format.js');const s=await openOffice();
  const a=researchIndex((await s.get(ids.a)).rich.content).catalog[0],b=researchIndex((await s.get(ids.b)).rich.content).catalog[0],archive=await createWorkspaceArchive(await s.snapshotWorkspace());s.close();
  const target=await openV3Database('source-library-'+crypto.randomUUID());await target.restoreWorkspace(await parseWorkspaceArchive(archive));const rows=await target.listLibrarySources();target.close();
  return {separate:a.id!==b.id,title:b.fields.title,archived:rows.length};
 },ids);
 expect(result).toEqual({separate:true,title:'Reusable research source',archived:1});
});

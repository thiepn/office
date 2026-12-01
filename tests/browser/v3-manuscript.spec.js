import {test,expect} from '@playwright/test';
test('saved manuscript orders chapter references, exports ZIP and survives native archive restore',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');const s=await openOffice();
  const rich=t=>({version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:t}]}]}});
  const a=await s.add('Chapter A','',rich('First chapter')),b=await s.add('Chapter B','',rich('Second chapter'));const p=await s.createProject('My manuscript');
  await s.saveProject(p.id,0,{chapterIds:[a.id,b.id]});s.close();return {a:a.id,b:b.id,p:p.id};
 });
 await page.reload();await page.getByText('Manuscript projects',{exact:true}).click();
 await expect(page.getByRole('heading',{name:'My manuscript'})).toBeVisible();
 await page.getByRole('button',{name:'Move chapter down 1',exact:true}).click();
 await expect(page.locator('.office-manuscript-card ol li').first()).toContainText('Chapter B');
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export manuscript Typst ZIP'}).click();expect((await download).suggestedFilename()).toMatch(/\.zip$/);
 const restored=await page.evaluate(async p=>{
  const {openOffice}=await import('/assets/store.js'),{openV3Database}=await import('/assets/v3/database.js'),{createWorkspaceArchive,parseWorkspaceArchive}=await import('/assets/v3/workspace-archive.js');
  const s=await openOffice(),bytes=await createWorkspaceArchive(await s.snapshotWorkspace());s.close();
  const target=await openV3Database('project-restore-'+crypto.randomUUID());await target.restoreWorkspace(await parseWorkspaceArchive(bytes));
  const snap=await target.snapshotProject(p),rows=await target.list();target.close();return {order:snap.records.map(d=>d.title),count:rows.length};
 },result.p);
 expect(restored).toEqual({order:['Chapter B','Chapter A'],count:2});
});

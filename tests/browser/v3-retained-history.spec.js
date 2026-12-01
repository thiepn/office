import {test,expect} from '@playwright/test';
test('native extended history survives archive restore and recovers old revision as a separate copy',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {openV3Database}=await import('/assets/v3/database.js'),{createWorkspaceArchive,parseWorkspaceArchive}=await import('/assets/v3/workspace-archive.js');
  const name='retained-'+crypto.randomUUID(),s=await openV3Database(name);
  let d=await s.add('Original','Revision 0');
  for(let i=1;i<=16;i++)d=await s.save(d.id,d.revision,{body:'Revision '+i});
  const rows=await s.listRevisions(d.id),archive=await createWorkspaceArchive(await s.snapshotWorkspace());s.close();
  const target=await openV3Database(name+'-restored');await target.restoreWorkspace(await parseWorkspaceArchive(archive));
  const copy=await target.recoverRevisionAsCopy(d.id,0),current=await target.get(d.id);target.close();
  return {count:rows.length,oldest:rows.at(-1).revision,compatibility:current.history.length,body:current.body,copy:copy.body,newId:copy.id!==d.id};
 });
 expect(result).toEqual({count:16,oldest:0,compatibility:12,body:'Revision 16',copy:'Revision 0',newId:true});
});
test('modern history panel offers recovery of revisions older than compatibility window',async({page})=>{
 await page.goto('/');
 const id=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');const s=await openOffice();
  let d=await s.add('Long history','',{version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph'}]}});
  for(let i=1;i<=14;i++)d=await s.save(d.id,d.revision,{title:'Saved '+i});s.close();return d.id;
 });
 await page.goto('/docs/?id='+id);await page.getByText('Document details and revision history',{exact:true}).click();
 await expect(page.getByRole('button',{name:'Recover revision 0 as copy',exact:true})).toBeVisible();
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Recover revision 0 as copy',exact:true}).click();
 await expect(page.getByRole('link',{name:'Open recovered document'})).toBeVisible();
});

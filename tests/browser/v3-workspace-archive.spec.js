import {test,expect} from '@playwright/test';
test('native workspace archives restore transactionally with collision protection',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {openLegacyOffice}=await import('/assets/store.js'),{openV3Database}=await import('/assets/v3/database.js'),{createWorkspaceArchive,parseWorkspaceArchive}=await import('/assets/v3/workspace-archive.js');
  const name='archive-'+crypto.randomUUID(),old=await openLegacyOffice(name),original=await old.add('Original','Protected');old.db.close();
  const source=await openV3Database(name);await source.save(original.id,0,{body:'Current'});
  const draft={kind:'thiepn-office-unsaved-draft',documentId:original.id,baseRevision:1,title:'Original',body:'Draft',rich:null,recoveryText:null,recordedAt:new Date().toISOString()};
  await source.saveDraft('tab-1',draft);
  const bytes=await createWorkspaceArchive(await source.snapshotWorkspace());source.close();
  const snapshot=await parseWorkspaceArchive(bytes),target=await openV3Database(name+'-restored');
  await target.restoreWorkspace(snapshot);
  let rejected=false;try{await target.restoreWorkspace(snapshot);}catch(e){rejected=/collision|existing document ID/.test(e.message);}
  const current=await target.get(original.id),protectedRecord=await target.legacy(original.id),drafts=await target.listDrafts(),count=(await target.list()).length;target.close();
  return {current:current.body,original:protectedRecord.body,draft:drafts[0].draft.body,count,rejected};
 });
 expect(result).toEqual({current:'Current',original:'Protected',draft:'Draft',count:1,rejected:true});
});
test('native ZIP is available from the modern library',async({page})=>{
 await page.goto('/');await page.getByText('File tools',{exact:true}).click();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export native workspace ZIP'}).click();
 expect((await download).suggestedFilename()).toMatch(/\.zip$/);
});

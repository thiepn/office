import {test,expect} from '@playwright/test';
test('read-only recovery reader preserves v1 database version and exports native and original records',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {openLegacyOffice}=await import('/assets/store.js'),{openV3Database}=await import('/assets/v3/database.js'),{openRecoveryReader}=await import('/assets/v3/recovery-reader.js');
  const name='office-recovery-'+crypto.randomUUID(),old=await openLegacyOffice(name);
  const original=await old.add('Original','Before upgrade');old.db.close();
  const pre=await openRecoveryReader(name),version=pre.db.version,preText=(await pre.original(original.id)).body;pre.close();
  const native=await openV3Database(name);await native.save(original.id,0,{body:'After upgrade'});
  const draft={kind:'thiepn-office-unsaved-draft',documentId:original.id,baseRevision:1,title:'Original',body:'Uncommitted',rich:null,recoveryText:null,recordedAt:new Date().toISOString()};
  await native.saveDraft('tab-1',draft);native.close();
  const reader=await openRecoveryReader(name),inventory=await reader.inventory(),current=await reader.current(original.id),protectedRecord=await reader.original(original.id),recoveredDraft=await reader.draft('tab-1');
  const backup=await reader.compatibilityBackup(current);reader.close();
  return {version,preText,native:inventory.native.length,legacy:inventory.legacy.length,drafts:inventory.drafts.length,current:backup.records[0].body,original:protectedRecord.body,draft:recoveredDraft.body};
 });
 expect(result).toEqual({version:1,preText:'Before upgrade',native:1,legacy:1,drafts:1,current:'After upgrade',original:'Before upgrade',draft:'Uncommitted'});
});
test('guest draft is journaled while normal save is blocked by a conflicting revision',async({page})=>{
 await page.goto('/?legacy=1');await page.getByRole('button',{name:'New document'}).click();
 const body=page.getByLabel('Document (Markdown)');await expect(body).toBeVisible();
 const id=new URL(page.url()).searchParams.get('id');
 await page.evaluate(async id=>{
  const {openOffice}=await import('/assets/store.js');const s=await openOffice();
  try{await s.save(id,0,{body:'External saved revision'});}finally{s.db.close();}
 },id);
 await body.fill('My conflicting draft');
 await expect(page.getByRole('status')).toContainText('changed in another tab');
 await expect.poll(()=>page.evaluate(async id=>{
  const {openOffice}=await import('/assets/store.js');const s=await openOffice();
  try{return (await s.listDrafts()).filter(x=>x.draft.documentId===id).map(x=>x.draft.body);}finally{s.db.close();}
 },id)).toContain('My conflicting draft');
 const recovery=await page.context().newPage();await recovery.goto('/recovery/');
 await expect(recovery.getByRole('heading',{name:'Document recovery'})).toBeVisible();
 await expect(recovery.getByRole('button',{name:'Export recovery draft'})).toBeVisible();
 const download=recovery.waitForEvent('download');await recovery.getByRole('button',{name:'Export recovery draft'}).click();
 expect((await download).suggestedFilename()).toMatch(/^office-draft-/);
});

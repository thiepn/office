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

test('guest editor inserts and repairs cross-chapter references; manuscript export and native restore retain the exact target',async({page},info)=>{
 await page.goto('/');const seeded=await page.evaluate(async()=>{
  const {openOffice}=await import('/assets/store.js'),{PAGE_DEFAULTS}=await import('/assets/page-format.js');const s=await openOffice();
  const target='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',p=text=>({type:'paragraph',content:[{type:'text',text}]}),rich=(label)=>({version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[p('Reference from '+label+' '),{type:'academicBlock',attrs:{id:target,kind:'theorem',label},content:[p('Theorem in '+label)]}]}});
  const a=await s.add('Chapter A','',rich('local')),b=await s.add('Chapter B','',rich('remote')),pjt=await s.createProject('Linked manuscript');await s.saveProject(pjt.id,0,{chapterIds:[a.id,b.id]});const bBefore=JSON.stringify(await s.get(b.id));s.close();return {a:a.id,b:b.id,p:pjt.id,target,bBefore};
 });
 await page.goto('/docs/?id='+seeded.a);const editor=page.locator('.tiptap[contenteditable=true]');
 await expect(editor).toBeVisible();await editor.locator(':scope > p').first().click();await page.keyboard.press('End');
 await page.getByText('References',{exact:true}).click();await page.getByRole('button',{name:'Insert cross-reference',exact:true}).click();
 const d=page.getByRole('dialog',{name:'Insert cross-reference'}),select=d.getByLabel('Reference target');
 await expect(select.locator('option').filter({hasText:'Chapter B — theorem · remote'})).toHaveCount(1);await select.selectOption(seeded.b+':'+seeded.target);await d.getByRole('button',{name:'Apply academic structure'}).click();
 const node=editor.locator('.office-academic-reference[data-target-document-id="'+seeded.b+'"]');await expect(node).toHaveText('Chapter B · Theorem [remote]');await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();await expect(node).toBeVisible();
 await node.click();await page.getByText('References',{exact:true}).click();await page.getByRole('button',{name:'Edit cross-reference',exact:true}).click();const edit=page.getByRole('dialog',{name:'Edit cross-reference'});
 await expect(edit.getByLabel('Reference target')).toHaveValue(seeded.b+':'+seeded.target);await expect(edit.getByLabel('Reference target').locator('option').filter({hasText:'Chapter B — theorem · remote'})).toHaveCount(1);
 const openTarget=edit.getByRole('link',{name:'Open target chapter'});
 await expect(openTarget).toHaveAttribute('href','/docs/?id='+encodeURIComponent(seeded.b)+'&target='+encodeURIComponent(seeded.target));
 // Exercise navigation itself, not only the constructed URL.
 const targetOpened=page.waitForEvent('popup');await openTarget.click();const targetPage=await targetOpened;
 await expect(targetPage.locator('.tiptap[contenteditable=true]')).toBeVisible();
 await expect.poll(()=>targetPage.evaluate(()=>{const n=window.getSelection()?.anchorNode;return (n?.nodeType===1?n:n?.parentElement)?.closest('[data-academic-id]')?.getAttribute('data-academic-id')??null;})).toBe(seeded.target);
 await targetPage.close();await page.bringToFront();
 // Repair to the local target and back. The target UUID is identical, but the
 // chapter identity must be removed/reapplied instead of conflated.
 await edit.getByLabel('Reference target').selectOption(seeded.target);await edit.getByRole('button',{name:'Apply academic structure'}).click();
 const local=editor.locator('.office-academic-reference');await expect(local).toHaveText('Theorem 1');await expect(local).not.toHaveAttribute('data-target-document-id',seeded.b);
 await local.click();await page.getByText('References',{exact:true}).click();await page.getByRole('button',{name:'Edit cross-reference',exact:true}).click();
 await expect(edit.getByLabel('Reference target').locator('option').filter({hasText:'Chapter B — theorem · remote'})).toHaveCount(1);await edit.getByLabel('Reference target').selectOption(seeded.b+':'+seeded.target);await edit.getByRole('button',{name:'Apply academic structure'}).click();
 await expect(node).toHaveText('Chapter B · Theorem [remote]');await expect(page.getByRole('status')).toHaveText('Saved locally');
 const result=await page.evaluate(async seed=>{
  const {openOffice}=await import('/assets/store.js'),{openV3Database}=await import('/assets/v3/database.js'),{createWorkspaceArchive,parseWorkspaceArchive}=await import('/assets/v3/workspace-archive.js'),{exportManuscriptProject}=await import('/assets/v3/manuscript-export.js');
  const s=await openOffice(),saved=await s.get(seed.a),b=await s.get(seed.b),ref=saved.rich.content.content[0].content.find(n=>n.type==='academicReference');
  const {recordFingerprint}=await import('/assets/v3/legacy-bridge.js');
  const before=await exportManuscriptProject(await s.snapshotProject(seed.p));
  const archive=await createWorkspaceArchive(await s.snapshotWorkspace());s.close();
  const target=await openV3Database('chapter-refs-'+crypto.randomUUID());await target.restoreWorkspace(await parseWorkspaceArchive(archive));const restored=await target.get(seed.a);
  const old=await target.snapshotProject(seed.p);await target.saveProject(seed.p,old.project.revision,{chapterIds:[seed.b,seed.a]});const moved=await exportManuscriptProject(await target.snapshotProject(seed.p));
  const reordered=await target.snapshotProject(seed.p);await target.saveProject(seed.p,reordered.project.revision,{chapterIds:[seed.a]});let rejected=false;try{await exportManuscriptProject(await target.snapshotProject(seed.p));}catch(e){rejected=/Unresolved manuscript reference/.test(e.message);}
  target.close();return {version:saved.rich.version,attrs:ref.attrs,unchanged:JSON.stringify(b)===seed.bBefore,saved,restored,archiveExact:await recordFingerprint(restored)===await recordFingerprint(saved),before:before.source,moved:moved.source,rejected};
 },seeded);
 expect(result.version).toBe(3);expect(result.attrs).toEqual({targetId:seeded.target,targetDocumentId:seeded.b});expect(result.unchanged).toBe(true);
 // Native ZIP uses canonicalJSON (sorted object keys). Object insertion order
 // is not a document field; retain full deep equality plus canonical digest.
 expect(result.restored).toEqual(result.saved);expect(result.archiveExact).toBe(true);
 expect(result.before).toMatch(/#text\("Reference from local "\)#link\(<office-[0-9a-f-]+>\)\[#text\("Theorem 2"\)\]/);
 expect(result.moved).toMatch(/#text\("Reference from local "\)#link\(<office-[0-9a-f-]+>\)\[#text\("Theorem 1"\)\]/);expect(result.rejected).toBe(true);
 await page.screenshot({path:info.outputPath('v2-cross-chapter-reference.png')});
});

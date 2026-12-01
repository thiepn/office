import {test,expect} from '@playwright/test';
import {readFile,writeFile,rm} from 'node:fs/promises';
test('exact guest package works offline with cached compiler and preserves documents',async({page,context},info)=>{
 await page.goto('/');
 await page.getByText('Offline access',{exact:true}).click();
 await page.getByRole('button',{name:'Prepare offline access',exact:true}).click();
 await expect(page.getByText('Offline release ready. Reload the workspace to use it.')).toBeVisible({timeout:180000});
 await page.getByRole('button',{name:'Reload workspace',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
 const details=await page.evaluate(async()=>{
  const names=(await caches.keys()).filter(n=>n.startsWith('thiepn-office-guest-v3-'));
  const cache=await caches.open(names[0]),paths=(await cache.keys()).map(r=>new URL(r.url).pathname);
  return {count:names.length,compiler:paths.includes('/assets/v3/pdf-runtime/worker.js'),callback:paths.includes('/auth/callback/'),account:paths.includes('/assets/account-bundle.js')};
 });
 expect(details).toEqual({count:1,compiler:true,callback:false,account:false});
 const marker='/tmp/office-pdf-test-disconnected';
 await writeFile(marker,'offline');
 try{
 // Confirm the origin really cannot answer an uncached request. This tests
 // all engines without relying on WebKit's failing offline reload emulation.
 await expect(page.request.get('/release.json?uncached=1',{timeout:3000})).rejects.toThrow();
 await page.reload();await page.getByRole('button',{name:'New document',exact:true}).click();
 const edit=page.locator('.tiptap[contenteditable=true]');await expect(edit).toBeVisible();await edit.click();await page.keyboard.type('OFFICE OFFLINE WRITING');
 await expect(page.getByRole('status')).toHaveText('Saved locally');await page.reload();await expect(edit).toContainText('OFFICE OFFLINE WRITING');
 await page.getByText('File',{exact:true}).click();await page.getByRole('button',{name:'Academic publication',exact:true}).click();
 const dl=page.waitForEvent('download',{timeout:150000});await page.getByRole('button',{name:'Download PDF locally',exact:true}).click();
 const download=await dl,p=info.outputPath('v3-offline.pdf');await download.saveAs(p);expect((await readFile(p)).subarray(0,5).toString()).toBe('%PDF-');
 await page.getByRole('button',{name:'Close publication'}).click();await page.goto('/recovery/');await expect(page.getByRole('heading',{name:'Document recovery'})).toBeVisible();
 }finally{await rm(marker,{force:true});}
});

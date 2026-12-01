import {test,expect} from '@playwright/test';
test('publication dialog exports an actual Typst ZIP',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const edit=page.locator('.tiptap[contenteditable=true]');await expect(edit).toBeVisible();await edit.click();await page.keyboard.type('Publication source');
 await page.getByText('File',{exact:true}).click();await page.getByRole('button',{name:'Academic publication',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Academic publication'});await expect(dialog).toBeVisible();
 const download=page.waitForEvent('download');await dialog.getByRole('button',{name:'Download Typst project ZIP'}).click();expect((await download).suggestedFilename()).toMatch(/-typst\.zip$/);
});

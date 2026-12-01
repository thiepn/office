import {test,expect} from '@playwright/test';
test('paragraph presets change the actual editor and persist compatible semantic heading',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 const edit=page.locator('.tiptap[contenteditable=true]');
 await expect(edit).toBeVisible();await edit.click();await page.keyboard.type('Preset heading');
 await page.getByText('Format',{exact:true}).click();
 await page.getByRole('button',{name:'Paragraph presets',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Paragraph presets'});
 await dialog.getByLabel('Paragraph preset').selectOption('heading-2');
 await dialog.getByRole('button',{name:'Apply paragraph preset'}).click();
 await expect(edit.locator('h2')).toHaveText('Preset heading');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.reload();await expect(edit.locator('h2')).toHaveText('Preset heading');
 await expect(edit.locator('h2 [data-office-typography]')).toHaveAttribute('data-office-size','18');
});

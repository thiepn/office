import {test,expect} from '@playwright/test';
test('equation palette inserts a matrix and reports local PDF compatibility without changing the saved schema',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.locator('.tiptap[contenteditable=true]').click();
 await page.locator('.modern-menu-bar').getByText('References',{exact:true}).click();
 await page.locator('.modern-menu[open]').getByRole('button',{name:'Insert display equation',exact:true}).click();
 const d=page.getByRole('dialog',{name:'Insert display equation'});await expect(d).toBeVisible();
 await d.getByText('Equation templates',{exact:true}).click();
 await d.getByRole('button',{name:'Matrix',exact:true}).click();
 await expect(d.getByLabel('Equation LaTeX')).toHaveValue('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}');
 await expect(d.getByText('Supported by the local PDF translation grammar.')).toBeVisible();
 await d.getByRole('button',{name:'Apply equation'}).click();
 await expect(page.locator('.office-equation-display math')).toBeVisible();
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 await page.reload();await expect(page.locator('.office-equation-display math')).toBeVisible();
});

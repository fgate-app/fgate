import {chromium,webkit,expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {storybookServer} from './fixtures/storybook-server.mjs';
const {base,close}=await storybookServer(),folder='/private/tmp/fg-wizard-restore';mkdirSync(folder,{recursive:true});
try{for(const type of [chromium,webkit]){
 const browser=await type.launch({...type===chromium?{channel:'chrome'}:{},headless:true});
 try{const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  for(const width of [1280,390])for(const story of ['first-run','existing-user']){
   await page.setViewportSize({width,height:1000});
   await page.goto(`${base}/iframe.html?id=settings-initial-setup-wizard--${story}&args=probeMs:20&globals=locale:ru;theme:light`);
   const wizard=page.getByRole('dialog',{name:'Мастер настройки FreedomGate',exact:true}),button=wizard.getByTestId('setup-restore');await expect(wizard).toBeVisible();
   if(story==='existing-user'){await expect(button).toHaveCount(0);await expect(page.getByTestId('setup-connections')).toHaveAttribute('aria-busy','false');await wizard.getByRole('button',{name:'Далее',exact:true}).click();await expect(button).toHaveCount(0);await expect(page.getByRole('dialog',{name:'Восстановить конфигурацию',exact:true})).toHaveCount(0);continue;}
   await expect(button).toBeVisible();await expect(button).toHaveText('Восстановить из копии');
   expect(await wizard.locator('.app-dialog-actions').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
   const buttons=wizard.locator('.app-dialog-actions>button');expect(await button.evaluate(el=>el===el.parentElement.firstElementChild)).toBe(true);
   const box=await button.boundingBox(),last=await buttons.last().boundingBox();expect(box.x).toBeLessThan(last.x);
   if(story==='first-run')await wizard.locator('input[maxlength="40"]').fill('owner_draft');
   await button.click();const restore=page.getByRole('dialog',{name:'Восстановить конфигурацию',exact:true});await expect(restore).toBeVisible();
   const preview=restore.getByTestId('configuration-preview'),secret=restore.getByTestId('configuration-import-secret');await expect(preview).toBeDisabled();
   await restore.locator('input[type="file"]').setInputFiles({name:'example.fgconfig',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'freedomgate-configuration',version:1,fixture:true}))});
   await secret.fill('Synthetic restore secret 42');await preview.click();await expect(restore.getByTestId('configuration-replace')).toBeVisible();await expect(restore.getByRole('checkbox')).toBeChecked();
   await restore.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{})));});
   expect(await restore.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
   await page.screenshot({path:`${folder}/${type.name()}-${width}-${story}.png`,animations:'disabled'});
   await restore.getByRole('button',{name:'Отмена',exact:true}).click();await expect(page.locator('dialog[open]')).toHaveCount(1);
   if(story==='first-run')await expect(wizard.locator('input[maxlength="40"]')).toHaveValue('owner_draft');
   await button.click();await expect(secret).toHaveValue('');await expect(restore.locator('input[type="file"]')).toHaveValue('');await expect(preview).toBeDisabled();
   await restore.getByRole('button',{name:'Отмена',exact:true}).click();await expect(page.locator('dialog[open]')).toHaveCount(1);
   if(story==='first-run'){await button.click();await restore.locator('input[type="file"]').setInputFiles({name:'example.fgconfig',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'freedomgate-configuration',version:1,fixture:true}))});await secret.fill('Synthetic restore secret 42');await preview.click();await restore.getByTestId('configuration-replace').click();await expect(page.locator('dialog[open]')).toHaveCount(0);}
  }
  expect(errors).toEqual([]);console.log(type.name()+': restore is available only on first setup; maintenance entry hides it across steps; first-run file/secret preview, cancellation and cleared secrets passed at desktop/mobile widths.');
 }finally{await browser.close();}
}}finally{await close();}

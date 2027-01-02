import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {createInitialAccount} from './fixtures/initial-account.mjs';
import {vgc} from './fixtures/vgc.mjs';
const folder=mkdtempSync(join(tmpdir(),'fg-vgc-ui-')),store=new Store(join(folder,'state.sqlite'));
const server=createServer(store);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],requests=[];page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));
 const base='http://127.0.0.1:'+server.address().port;
 await page.goto(base,{waitUntil:'networkidle'});await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('Synthetic UI fixture password');await createInitialAccount(page);await page.getByTestId('overview-dashboard').waitFor();
 await page.goto(base+'/connections',{waitUntil:'networkidle'});
 await page.getByTestId('add-exit').click();await page.getByRole('menuitem',{name:'Add config',exact:true}).click();
 const dialog=page.locator('dialog[open]:not([inert])');await dialog.getByLabel('Link or configuration',{exact:true}).fill('https://example.com/'+vgc());
 await expect(dialog.getByText(/Cloak is not supported/)).toBeVisible();await page.getByTestId('dialog-add-exit').click();
 const selection=page.getByRole('dialog',{name:'Select connections',exact:true});await expect(selection).toBeVisible();await expect(selection.getByRole('checkbox')).toHaveCount(4);
 await expect(selection.getByText(/Cloak is not supported/)).toBeVisible();await page.screenshot({path:'/private/tmp/fg-vgc-selection.png',animations:'disabled'});
 await page.getByTestId('gateway-add-selected').click();await selection.waitFor({state:'hidden'});
 assert.equal(store.profiles().filter(row=>!row.builtin).length,3);
 assert.equal(requests.some(url=>url.startsWith('https://example.com/')),false);
 for(const [locale,text] of [['ru','Cloak не поддерживается'],['zh-CN','不支持 Cloak']]){
  await page.evaluate(locale=>localStorage.setItem('fg.locale',locale),locale);await page.reload({waitUntil:'networkidle'});
  await page.setViewportSize({width:390,height:900});await page.getByTestId('add-exit').click();await page.getByRole('menuitem',{name:locale==='ru'?'Добавить конфиг':'添加配置',exact:true}).click();
  const active=page.locator('dialog[open]:not([inert])');await active.locator('textarea').fill(vgc());await expect(active.getByText(text,{exact:false})).toBeVisible();await active.locator('.dialog-close').click();
 }
 assert.deepEqual(errors,[]);console.log('VGC UI: local wrapper parsing, three-record selection, notices in EN/RU/ZH, mobile layout and no wrapper requests passed.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(folder,{recursive:true,force:true});}

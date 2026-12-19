import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,expect} from '@playwright/test';
import {storybookServer} from './fixtures/storybook-server.mjs';

const server=await storybookServer(),screenshots='/private/tmp/fg-device-notifications';
await mkdir(screenshots,{recursive:true});
const labels={
 en:{tracking:'Track device state',category:'Device and gateway state changes',save:'Save',cancel:'Cancel',edit:'Edit',name:'Client',mac:'MAC address',ip:'IP address'},
 ru:{tracking:'Отслеживать состояние устройства',category:'Состояние устройств и их шлюзов'},
 'zh-CN':{tracking:'跟踪设备状态',category:'设备及其网关的状态变化'},
};
const results=[];
try{
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
  try{
   const page=await browser.newPage({viewport:{width:1200,height:1000}}),errors=[],unexpected=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(!['http:','https:'].includes(url.protocol) || url.origin===new URL(server.base).origin)return route.continue();
    unexpected.push(url.origin);return route.abort();
   });
   async function story(id,locale='en',theme='light'){
    await page.goto(`${server.base}/iframe.html?id=settings-device-notifications--${id}&viewMode=story&globals=theme:${theme};locale:${locale}`);
   }
   const tracking=()=>page.getByRole('switch',{name:labels.en.tracking,exact:true});
   const dialog=()=>page.locator('dialog[open]').first();
   const reopen=()=>page.getByRole('button',{name:'Edit',exact:true}).click();
   await story('client');
   await expect(dialog().getByLabel('Client',{exact:true})).toHaveValue('Living room TV');
   await expect(dialog().getByLabel('MAC address',{exact:true})).toBeDisabled();
   await expect(tracking()).not.toBeChecked();
   await page.getByRole('button',{name:'Help for Track device state',exact:true}).click();
   await expect(page.getByRole('tooltip')).toContainText('Enable device notifications in Telegram settings');
   await expect(tracking()).not.toBeChecked();
   await page.keyboard.press('Escape');
   await tracking().click();await dialog().getByRole('button',{name:'Cancel',exact:true}).click();
   await expect(page.locator('dialog[open]')).toHaveCount(0);await reopen();await expect(tracking()).not.toBeChecked();
   await tracking().click();await dialog().getByLabel('Client',{exact:true}).fill('Office TV');
   await dialog().getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('dialog[open]')).toHaveCount(0);
   await reopen();await expect(tracking()).toBeChecked();await expect(dialog().getByLabel('Client',{exact:true})).toHaveValue('Office TV');
   // A changed extension field participates in AppDialog's existing unsaved-change guard.
   await tracking().click();await page.mouse.click(5,5);
   await expect(page.getByRole('dialog',{name:'Exit without saving',exact:true})).toBeVisible();
   await story('transit-device');await expect(dialog().getByLabel('IP address',{exact:true})).toHaveValue('192.0.2.24');
   await expect(dialog().getByLabel('IP address',{exact:true})).toBeDisabled();
   assert.equal(await dialog().getByLabel('MAC address',{exact:true}).count(),0);
   await tracking().click();await dialog().getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('dialog[open]')).toHaveCount(0);
   await reopen();await expect(tracking()).toBeChecked();
   await story('read-only-device');await expect(tracking()).toBeDisabled();await expect(tracking()).toBeChecked();
   await expect(dialog().getByRole('button',{name:'Save',exact:true})).toBeDisabled();
   await story('telegram');const form=page.getByTestId('telegram-settings');await form.waitFor();
   const category=()=>form.getByRole('checkbox',{name:/^Device and gateway state changes/});
   await expect(form.getByRole('checkbox')).toHaveCount(6);await expect(category()).not.toBeChecked();
   await page.getByRole('button',{name:'Help for Device and gateway state changes',exact:true}).click();
   await expect(page.getByRole('tooltip')).toContainText('devices with state tracking enabled');
   await expect(category()).not.toBeChecked();await page.keyboard.press('Escape');
   await category().click();await expect(form.getByRole('button',{name:'Send test notification',exact:true})).toBeDisabled();
   await form.getByRole('button',{name:'Save',exact:true}).click();await expect(category()).toBeChecked();
   await expect(form.getByRole('button',{name:'Send test notification',exact:true})).toBeEnabled();
   await story('telegram-device-events-enabled');await expect(category()).toBeChecked();
   await story('telegram-disabled');await expect(form.getByRole('switch')).not.toBeChecked();
   await expect(category()).toBeChecked();await expect(form.getByRole('button',{name:'Send test notification',exact:true})).toBeDisabled();
   for(const locale of ['en','ru','zh-CN']){
    for(const theme of ['light','dark']){
     await page.setViewportSize({width:1200,height:1000});
     await story('client',locale,theme);await expect(page.getByRole('switch',{name:labels[locale].tracking,exact:true})).toBeVisible();
     await page.screenshot({animations:'disabled',path:`${screenshots}/${engine.name()}-client-${locale}-${theme}.png`});
     await story('telegram',locale,theme);await expect(page.getByRole('checkbox',{name:new RegExp('^'+labels[locale].category)})).toBeVisible();
     await page.screenshot({animations:'disabled',path:`${screenshots}/${engine.name()}-telegram-${locale}-${theme}.png`,fullPage:true});
    }
   }
   await page.setViewportSize({width:390,height:844});
   for(const id of ['client','transit-device','telegram']){
    await story(id,'ru');
    await expect(page.getByRole(id==='telegram'?'checkbox':'switch',{name:new RegExp('^'+(id==='telegram'?labels.ru.category:labels.ru.tracking))})).toBeVisible();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(id!=='telegram')assert.ok(await dialog().evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.screenshot({animations:'disabled',path:`${screenshots}/${engine.name()}-${id}-mobile.png`,fullPage:true});
   }
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   results.push({browser:engine.name(),saveCancelReopen:true,unsavedGuard:true,readOnly:true,transit:true,telegram:true,locales:3,themes:2,mobile:true,externalRequests:0,pageErrors:errors});
  }finally{await browser.close();}
 }
 console.log(JSON.stringify({results,screenshots},null,2));
}finally{await server.close();}

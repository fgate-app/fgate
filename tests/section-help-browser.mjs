import {createInitialAccount} from './fixtures/initial-account.mjs';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
const store=new Store(':memory:'),server=createServer(store,{resourceFetch:async()=>{throw Error('Fixture offline.');}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('Help browser fixture 12345');await createInitialAccount(page);await page.getByTestId('section-help').waitFor();
 for(const locale of ['en','ru','zh-CN']){
  await page.evaluate(locale=>localStorage.setItem('fg.locale',locale),locale);
  for(const path of ['/overview','/access-points','/connections','/clients','/routes/domains','/journal']){
   await page.goto(base+path,{waitUntil:'networkidle'});
   const trigger=page.getByTestId('section-help'),popup=page.getByTestId('section-help-popup');
   await expect(popup).toHaveCount(0);await trigger.click();await expect(popup).toBeVisible();
   assert.equal(await popup.evaluate(el=>getComputedStyle(el).padding),'0px');
   assert.ok((await popup.innerText()).length>10);assert.ok(!(await popup.innerText()).includes('sectionHelp.'));
   await expect(popup.getByRole('dialog')).toBeFocused();
   if(['/connections','/routes/domains','/journal'].includes(path))await expect(popup.locator('h2')).toHaveCount(3);
   await page.keyboard.press('Escape');await expect(popup).toHaveCount(0);await expect(trigger).toBeFocused();
  }
  await page.goto(base+'/settings/system',{waitUntil:'networkidle'});await expect(page.getByTestId('section-help')).toHaveCount(0);
 }
 await page.evaluate(()=>localStorage.setItem('fg.locale','ru'));
 await page.setViewportSize({width:390,height:420});await page.goto(base+'/connections',{waitUntil:'networkidle'});
 await page.getByTestId('section-help').click();const popup=page.getByTestId('section-help-popup');await expect(popup).toBeVisible();
 await expect.poll(()=>popup.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
 const bounds=await popup.boundingBox();assert.ok(bounds.x>=0 && bounds.x+bounds.width<=390 && bounds.y>=0 && bounds.y+bounds.height<=420);
 await popup.evaluate(el=>el.scrollTop=el.scrollHeight);assert.ok(await popup.evaluate(el=>el.scrollTop>0));
 await page.screenshot({path:'/private/tmp/fg-section-help-mobile.png',animations:'disabled'});
 await page.locator('h1').click();await expect(popup).toHaveCount(0);
 await page.setViewportSize({width:1280,height:900});await page.getByTestId('section-help').click();await expect(popup).toBeVisible();await page.screenshot({path:'/private/tmp/fg-section-help-desktop.png',animations:'disabled'});
 assert.deepEqual(errors,[]);console.log('Section help: all pages and locales, tab headings, settings exclusion, keyboard, outside click, viewport and mobile scrolling passed.');
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();}

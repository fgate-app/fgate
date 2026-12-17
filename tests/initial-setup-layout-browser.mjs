import {storybookServer} from './fixtures/storybook-server.mjs';
import {assertSetupLayout} from './fixtures/setup-layout.mjs';
import {chromium,webkit,expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
const {base,close}=await storybookServer(),folder='/private/tmp/fg-vertical-card';mkdirSync(folder,{recursive:true});
try{for(const type of [chromium,webkit]){
 const browser=await type.launch({...type===chromium?{channel:'chrome'}:{},headless:true});
 try{
  const page=await browser.newPage();
  for(const width of [1280,768,390])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});
   await page.goto(`${base}/iframe.html?id=settings-initial-setup-wizard--existing-user&viewMode=story&args=probeMs:20&globals=theme:${theme};locale:ru`);
   const dialog=page.getByRole('dialog');await dialog.waitFor();await dialog.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{})));});
   await expect(page.getByTestId('setup-connections')).toHaveAttribute('aria-busy','false');
   expect(await page.evaluate(()=>!!document.activeElement?.closest('.app-dialog-head,.app-dialog-actions'))).toBe(false);
   const options={gap:width<=600?16:24,context:`${type.name()}/${width}/${theme}`};
   await assertSetupLayout(page,options);
   const tableStyle=await page.getByTestId('setup-connection-list').evaluate(el=>({head:getComputedStyle(el.tHead).clipPath,border:getComputedStyle(el).borderTopWidth}));expect(tableStyle).toEqual({head:'inset(50%)',border:'1px'});
   if(width>900){const widths=await page.getByTestId('setup-connection-list').locator('tbody tr:first-child td').evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().width));expect(Math.abs(widths[0]-widths[1])).toBeLessThanOrEqual(1);}
   const colors=await page.locator('.setup-connections').evaluate(el=>{const reference=document.createElement('span');reference.className='app-count';el.append(reference);const tag=getComputedStyle(el.querySelector('.setup-recommended')),count=getComputedStyle(reference),colors={tag:[tag.backgroundColor,tag.color],count:[count.backgroundColor,count.color]};reference.remove();return colors;});expect(colors.tag).toEqual(colors.count);await expect(page.locator('.setup-content .data-card-head .app-count')).toHaveCount(0);
   await expect(page.getByRole('button',{name:'Назад',exact:true})).toHaveCount(0);
   for(let index=0;index<2;index++){await page.getByRole('button',{name:'Далее',exact:true}).click();await expect(page.getByRole('button',{name:'Назад',exact:true})).toHaveCount(0);}
   const switches=page.locator('.setup-dns-settings .app-switch');await expect(switches).toHaveCount(2);
   const first=await switches.nth(0).boundingBox(),second=await switches.nth(1).boundingBox();
   expect(first.height).toBe(44);expect(second.height).toBe(44);expect(second.y-first.y-first.height).toBe(24);
   await page.screenshot({path:`${folder}/${type.name()}-${width}-${theme}-dns.png`,animations:'disabled'});
   await page.getByRole('button',{name:'Далее',exact:true}).click();
   await expect(page.getByTestId('setup-service-table')).toHaveAttribute('aria-busy','false',{timeout:20000});const serviceTableStyle=await page.getByTestId('setup-service-table').evaluate(el=>({head:getComputedStyle(el.tHead).clipPath,border:getComputedStyle(el).borderTopWidth}));expect(serviceTableStyle).toEqual({head:'inset(50%)',border:'1px'});await expect(page.getByRole('heading',{level:3,name:'Правила',exact:true})).toBeVisible();await assertSetupLayout(page,options);
   await page.screenshot({path:`${folder}/${type.name()}-${width}-${theme}.png`,animations:'disabled'});
   const before=await page.locator('.setup-stepper-panel').boundingBox();
   const scroll=await page.locator('.setup-content').evaluate(el=>{el.scrollTop=el.scrollHeight;return {top:el.scrollTop,needed:el.scrollHeight>el.clientHeight};});
   if(scroll.needed)expect(scroll.top).toBeGreaterThan(0);await assertSetupLayout(page,options);
   const after=await page.locator('.setup-stepper-panel').boundingBox();
   expect(after.y).toBe(before.y);expect(after.height).toBe(before.height);
   await page.getByRole('button',{name:'Далее',exact:true}).click();
   await expect(page.locator('.setup-summary.app-definition-list')).toBeVisible();
   await expect(page.locator('.setup-content>.app-info-block')).toContainText('После применения');
   await page.screenshot({path:`${folder}/${type.name()}-${width}-${theme}-review.png`,animations:'disabled'});
  }
  await page.goto(`${base}/iframe.html?id=settings-initial-setup-wizard--first-run&viewMode=story&globals=theme:light;locale:ru`);
  const field=page.locator('.setup-content input').first();await field.waitFor();
  await page.getByRole('dialog').evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{})));});
  await field.focus();
  expect(await field.evaluate(el=>{const field=el.getBoundingClientRect(),panel=el.closest('.setup-content').getBoundingClientRect();return field.left-panel.left;})).toBeGreaterThanOrEqual(8);
  await page.screenshot({path:`${folder}/${type.name()}-focused-field.png`,animations:'disabled'});
  console.log(type.name()+': full-height stepper card, no divider, desktop/tablet/mobile and scrolling passed in both themes.');
 }finally{await browser.close();}
}}finally{await close();}

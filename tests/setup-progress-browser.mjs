import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {storybookServer} from './fixtures/storybook-server.mjs';
const {base,close}=await storybookServer();
try{for(const [engine,type] of Object.entries({chromium,webkit})){
 const browser=await type.launch(engine==='chromium'?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[];let requests=0;page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(request.url().includes('/api/'))requests++;});
  for(const locale of ['en','ru','zh-CN']){
   await page.setViewportSize({width:locale==='ru'?390:1280,height:1000});
   const dictionary=JSON.parse(readFileSync('web/src/locales/'+locale+'.json')),t=(key,params={})=>Object.entries(params).reduce((value,[name,text])=>value.replace('{'+name+'}',text),dictionary[key] || key);
   await page.goto(`${base}/iframe.html?id=settings-initial-setup-wizard--existing-user&args=probeMs:1200&globals=theme:light;locale:${locale}`);
   const status=page.getByTestId('setup-initial-check-status'),block=page.getByTestId('setup-initial-check'),progress=block.locator('progress');
   await expect(status).toHaveText(t('setup.checkingGateway',{name:t('setup.connection.direct')}));await expect(progress).not.toHaveAttribute('value');
   const bar=await progress.boundingBox(),label=await status.boundingBox();assert.ok(label.y>=bar.y+bar.height,'current check appears below the bar');
   await expect(status).toHaveText(t('setup.checkingGatewayStrategy',{name:t('setup.connection.dpi'),strategy:t('Подмена контрольной суммы')}));await expect(progress).toHaveAttribute('value','1');
   await expect(status).toHaveText(t('setup.checkingGateway',{name:'Tor'}));await expect(progress).toHaveAttribute('value','2');
   await expect(page.getByTestId('setup-connections')).toHaveAttribute('aria-busy','false');await expect(block).not.toBeVisible();
   await page.getByRole('button',{name:t('setup.retry'),exact:true}).click();const row=page.locator('[data-gateway-id="builtin-direct"]');await expect(block).not.toBeVisible();await expect(row.locator('.setup-row-status')).toHaveText(t('setup.checkingGateway',{name:t('setup.connection.direct')}));await expect(row.getByRole('progressbar')).toBeVisible();
   await page.getByRole('button',{name:t('setup.cancelCheck'),exact:true}).click();await expect(page.getByTestId('setup-connections')).toHaveAttribute('aria-busy','false');await expect(status).not.toBeVisible();
  }
  assert.equal(requests,0);assert.deepEqual(errors,[]);console.log(engine+': current gateway/strategy shown below first progress, actual completion counts, row status on recheck and cancellation passed in EN/RU/zh-CN without extra requests.');
 }finally{await browser.close();}
}}finally{await close();}

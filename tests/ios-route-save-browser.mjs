import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';import {Auth} from '../server/auth.js';import {createServer} from '../server/index.js';
for(const engine of [chromium,webkit])for(const count of [2,14]){
 const dir=mkdtempSync(join(tmpdir(),'fg-ios-route-')),store=new Store(':memory:');
 await new Auth(store.db).create({username:'admin',password:'test mobile route password'},true);
 const proxy=store.importProfile({value:'socks5://fixture.example:1080#Fixture'}),usa=store.saveConnectionGroup(null,{name:'USA',members:[proxy.id]}),europe=store.saveConnectionGroup(null,{name:'Europe',members:[proxy.id]});
 for(let i=2;i<count;i++)store.saveConnectionGroup(null,{name:'Group '+i,members:[proxy.id]});
 const rule=store.addRouteGroup({name:'Mobile rule',entries:['example.com'],routeId:usa.id});
 // Avoid unrelated catalogue network downloads while exercising the real route API.
 const server=createServer(store,{telegramOptions:{stateDir:dir},domainListUpdate:async()=>({ok:true})});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});page.setDefaultTimeout(15000);
  await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('test mobile route password');await page.getByRole('button',{name:'Sign in',exact:true}).tap();await page.getByRole('heading',{name:'Overview'}).waitFor();
  await page.goto(base+'/routes/domains');await page.getByTestId('route-group-row').filter({hasText:'Mobile rule'}).locator('.name-cell').tap();
  const dialog=page.getByRole('dialog'),select=dialog.getByRole('combobox',{name:'Route',exact:true});await expect(select).toHaveValue(/USA/);await select.tap();await expect(page.locator('.popup-list')).toHaveAttribute('data-overlay-state','open');
  const option=page.getByRole('option').filter({hasText:'Europe'}),b=await option.boundingBox(),touch={pointerType:'touch',pointerId:4,isPrimary:true,button:0,clientX:b.x+20,clientY:b.y+20};await option.dispatchEvent('pointerdown',touch);await option.dispatchEvent('pointerup',touch);await expect(select).toHaveValue(/Europe/);await page.waitForTimeout(300);assert.equal(store.routeGroup(rule.id).routeId,usa.id,'selection alone must not save');
  const responsePromise=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/api/routes/'));await dialog.getByTestId('dialog-save-group').tap();const response=await responsePromise;assert.equal(response.status(),200);assert.equal(response.request().postDataJSON().routeId,europe.id);await expect(dialog).toHaveCount(0);assert.equal(store.routeGroup(rule.id).routeId,europe.id);await page.reload();await expect(page.getByTestId('route-group-row').filter({hasText:'Mobile rule'}).getByTestId('route-label')).toContainText('Europe');
  console.log(engine.name()+' '+count+' groups: touch without click selects Europe, PUT persists it and reload retains it');
 }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}
}

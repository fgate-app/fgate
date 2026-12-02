import {webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';import {Auth} from '../server/auth.js';import {createServer} from '../server/index.js';
for(const engine of [webkit])for(const groupCount of [2]){
 const dir=mkdtempSync(join(tmpdir(),'fg-mobile-route-')),store=new Store(':memory:');
 await new Auth(store.db).create({username:'admin',password:'test mobile route password'},true);
 const p=store.importProfile({value:'socks5://fixture.example:1080#Fixture'}),us=store.saveConnectionGroup(null,{name:'USA',members:[p.id]}),eu=store.saveConnectionGroup(null,{name:'Europe',members:[p.id]});
 for(let n=2;n<groupCount;n++)store.saveConnectionGroup(null,{name:'Extra group '+n,members:[p.id]});
 const rule=store.addRouteGroup({name:'Mobile rule',entries:['example.com'],routeId:us.id});
 const server=createServer(store,{telegramOptions:{stateDir:dir}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await engine.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});page.setDefaultTimeout(10000);
  await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('test mobile route password');await page.getByRole('button',{name:'Sign in',exact:true}).tap();await page.getByRole('heading',{name:'Overview'}).waitFor();
  await page.goto(base+'/routes/domains');await page.getByTestId('route-group-row').filter({hasText:'Mobile rule'}).locator('.name-cell').tap();
  const dialog=page.getByRole('dialog'),select=dialog.getByRole('combobox',{name:'Route',exact:true});await expect(select).toHaveValue(/USA/);await select.tap();await page.getByRole('option').filter({hasText:'Europe'}).tap();await expect(select).toHaveValue(/Europe/);await page.waitForTimeout(400);await expect(select).toHaveValue(/Europe/);
  page.on('request',r=>{if(['POST','PUT'].includes(r.method()))console.log('WRITE',r.method(),r.url());});page.on('pageerror',e=>console.log('PAGE ERROR',e.message));await page.evaluate(()=>{window.trace=[];for(const k of ['pointerdown','pointerup','click','focusin','focusout'])document.addEventListener(k,e=>{const b=e.target.closest('button');if(b)window.trace.push([k,b.textContent,b.disabled]);},true);});
  const saving=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/api/routes/'),{timeout:30000});await expect(dialog.getByTestId('dialog-save-group')).toBeEnabled();await dialog.getByTestId('dialog-save-group').tap();await page.waitForTimeout(1000);console.log('BUTTON TRACE',await page.evaluate(()=>window.trace));console.log('TOASTS',await page.locator('[role=alert],.app-toast').allTextContents());console.log('ROUTE STORED',store.routeGroup(rule.id).routeId===eu.id);await page.screenshot({path:'/tmp/fg-mobile-save-debug.png'});const response=await saving;assert.equal(response.status(),200,await response.text());await expect(dialog).toHaveCount(0,{timeout:15000});assert.equal(store.routeGroup(rule.id).routeId,eu.id);await page.reload();await expect(page.getByTestId('route-group-row').filter({hasText:'Mobile rule'}).getByTestId('route-label')).toContainText('Europe');
  console.log(engine.name()+' ('+groupCount+' gateway groups): mobile route switches USA → Europe and persists across reload');
 }finally{await browser.close();await new Promise(r=>server.close(r));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}
}

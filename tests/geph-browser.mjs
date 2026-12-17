import {createInitialAccount} from './fixtures/initial-account.mjs';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
const dir=mkdtempSync(join(tmpdir(),'fg-geph-browser-')),store=new Store(join(dir,'db')),server=createServer(store);await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[],profile=store.profiles().find(p=>p.engine==='geph');page.on('pageerror',e=>errors.push(e.message));const base='http://127.0.0.1:'+server.address().port;
 await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('fixture password 12345');await createInitialAccount(page);await page.getByTestId('overview-dashboard').waitFor();await page.goto(base+'/connections');
 const row=page.locator('[data-testid="exit-row"][data-engine="geph"]');await expect(row).toHaveCount(1);await expect(row.getByRole('switch')).not.toBeChecked();
 await page.getByTestId('add-exit').click();await expect(page.getByRole('menuitem',{name:'Geph',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
 await row.locator('.row-menu-trigger').click();await expect(page.getByRole('menuitem',{name:/^(Remove|Delete)$/,exact:true})).toHaveCount(0);await page.getByRole('menuitem',{name:'Configure',exact:true}).click();
 const dialog=page.locator('dialog[open]');await expect(dialog.getByLabel('Name',{exact:true})).toBeDisabled();await expect(page.getByTestId('geph-secret')).toBeVisible();await page.getByTestId('geph-secret').fill('fixture-geph-browser-secret');await page.getByTestId('dialog-add-exit').click();await expect(dialog).toHaveCount(0);assert.equal(store.gephKey(profile.id),'fixture-geph-browser-secret');
 await row.locator('.row-menu-trigger').click();await page.getByRole('menuitem',{name:'Configure',exact:true}).click();await expect(page.getByTestId('geph-secret')).toHaveValue('');await expect(page.getByTestId('geph-secret')).toHaveAttribute('placeholder','Leave empty to keep the saved key');
 await page.getByTestId('gateway-wrap').check();await page.getByTestId('gateway-wrap-select').click();await page.getByRole('option',{name:'Tor',exact:true}).click();await page.getByTestId('dialog-add-exit').click();await expect(dialog).toHaveCount(0);assert.equal(store.profiles().find(p=>p.id===profile.id).gatewayId,store.profiles().find(p=>p.engine==='tor').id);assert.equal(store.gephKey(profile.id),'fixture-geph-browser-secret');
 // Native installation is tested separately; exercise the shared switch on this UI fixture.
 let toggles=0;await page.route('**/api/profiles/'+profile.id,async route=>{if(route.request().method()!=='PUT')return route.continue();const body=route.request().postDataJSON();assert.deepEqual(Object.keys(body),['enabled']);toggles++;await route.fulfill({json:store.updateProfile(profile.id,body)});});
 await row.locator('.app-switch').click();await expect(row.getByRole('switch')).toBeChecked();await row.locator('.app-switch').click();await expect(row.getByRole('switch')).not.toBeChecked();assert.equal(toggles,2);assert.equal(store.gephKey(profile.id),'fixture-geph-browser-secret');await page.unroute('**/api/profiles/'+profile.id);
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await row.locator('.row-menu-trigger').click();await page.getByRole('menuitem',{name:'Configure',exact:true}).click();await expect(page.getByTestId('geph-secret')).toBeVisible();await expect(page.getByTestId('gateway-wrap')).toBeVisible();await page.screenshot({path:'/tmp/fg-geph-settings-'+theme+'.png',animations:'disabled'});await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }
 await page.setViewportSize({width:390,height:844});await row.locator('.name-cell').click();await expect(page.getByTestId('geph-secret')).toBeVisible();await expect(page.getByTestId('gateway-wrap')).toBeVisible();assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));await page.screenshot({path:'/tmp/fg-geph-settings-mobile.png',animations:'disabled'});assert.deepEqual(errors,[]);console.log('Geph built-in, protected name, private key form, keep-key save, wrapping and light/dark/mobile passed.');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));store.close();rmSync(dir,{recursive:true,force:true});}

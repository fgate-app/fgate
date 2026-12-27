import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {createInitialAccount} from './fixtures/initial-account.mjs';

const stateDir=mkdtempSync(join(tmpdir(),'fg-dns-autosave-')),previousState=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=stateDir;
const store=new Store(':memory:');let fail=false,hold=null,applyCount=0,statusReads=0;
const supervisor={status:()=>({state:'running'}),setRoutes(devices,groups,profiles,configs,connectionGroups,transit){this._routes={devices,groups,profiles,configs,connectionGroups,transit};},reapply:async()=>({ok:true}),apply:async()=>{applyCount++;if(hold)await hold;return {ok:!fail,error:'Fixture resolver rejection'};}};
const server=createServer(store,{supervisor});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1280,height:1000}});page.setDefaultTimeout(15000);const errors=[],writes=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(request.method()==='PUT' && new URL(request.url()).pathname.startsWith('/api/dns'))writes.push({path:new URL(request.url()).pathname,body:request.postDataJSON()});});
 await page.route('**/api/dns/status*',route=>{statusReads++;return route.fulfill({json:{statuses:{}}});});
 const base='http://127.0.0.1:'+server.address().port;
 await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('Fixture password 12345');await createInitialAccount(page);
 await page.goto(base+'/settings/dns',{waitUntil:'networkidle'});await page.getByTestId('resolver-pool').waitFor();assert.equal(writes.length,0);const initialStatusReads=statusReads;
 const originalRange=store.dnsSettings().fakeIpRange;await page.getByLabel('fake-ip range',{exact:true}).fill('unfinished draft');
 async function add(button,url,bootstrap=false){
  await page.getByRole('button',{name:button,exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByPlaceholder(bootstrap?'1.1.1.1':'https://dns.example/dns-query',{exact:true}).fill(url);await dialog.getByTestId(bootstrap?'dialog-add-bootstrap':'dialog-add-resolver').click();await expect(dialog).not.toBeVisible();
 }
 const targets=[['Add resolver','nameservers','resolver-pool','https://pool.resolver.test/dns-query'],['Add fallback resolver','fallback','resolver-fallback','https://fallback.resolver.test/dns-query'],['Add proxy-address resolver','proxyServerNameservers','resolver-proxy','tls://proxy.resolver.test'],['Add bootstrap resolver','defaultNameservers','resolver-bootstrap','203.0.113.53']];
 for(const [button,list,testId,url] of targets){const before=writes.length;await add(button,url,list==='defaultNameservers');await expect.poll(()=>store.dnsSettings()[list].some(row=>(typeof row==='string'?row:row.url)===url)).toBe(true);assert.equal(writes.length,before+1);assert.equal(writes.at(-1).path,'/api/dns/resolvers');assert.deepEqual(Object.keys(writes.at(-1).body).sort(),['entries','list']);assert.equal(store.dnsSettings().fakeIpRange,originalRange);await expect(page.getByLabel('fake-ip range',{exact:true})).toHaveValue('unfinished draft');await expect(page.getByTestId(testId).locator('tbody tr').filter({hasText:url})).toHaveCount(1);}
 const pool=targets[0],row=page.getByTestId(pool[2]).locator('tbody tr').filter({hasText:pool[3]});await row.getByRole('combobox').click();await page.getByRole('option',{name:'Direct',exact:true}).click();await expect.poll(()=>store.dnsSettings().nameservers.find(row=>row.url===pool[3])?.via).toBe('DIRECT');
 // A failed save restores the previous selector value and leaves the draft.
 fail=true;await row.getByRole('combobox').click();await page.getByRole('option',{name:'Default',exact:true}).click();await expect(row.getByRole('combobox')).toHaveValue('Direct');assert.equal(store.dnsSettings().nameservers.find(row=>row.url===pool[3]).via,'DIRECT');await expect(page.locator('.toast').filter({hasText:'Fixture resolver rejection'})).toBeVisible();fail=false;
 assert.equal(statusReads,initialStatusReads,'resolver edits do not trigger resolver probes');await page.reload({waitUntil:'networkidle'});const reloadedStatusReads=statusReads;await expect(page.getByLabel('fake-ip range',{exact:true})).toHaveValue(originalRange);for(const [,list,,url] of targets)assert.ok(store.dnsSettings()[list].some(row=>(typeof row==='string'?row:row.url)===url));
 // Pending saves disable every list action and the separate general Save.
 let release;hold=new Promise(resolve=>{release=resolve;});const before=writes.length;
 await add('Add fallback resolver','https://pending.resolver.test/dns-query');await expect(page.getByTestId('add-resolver')).toBeDisabled();await expect(page.getByTestId('save-dns')).toBeDisabled();await expect(row.getByRole('combobox')).toBeDisabled();assert.equal(writes.length,before+1);release();hold=null;await expect(page.getByTestId('add-resolver')).toBeEnabled();
 async function remove(testId,url){const target=page.getByTestId(testId).locator('tbody tr').filter({hasText:url});await target.getByRole('button',{name:'Actions',exact:true}).click();await page.getByRole('menuitem',{name:'Remove',exact:true}).click();await page.getByTestId('confirm-delete').click();}
 for(const [,list,testId,url] of targets){const before=writes.length;await remove(testId,url);await expect.poll(()=>store.dnsSettings()[list].some(row=>(typeof row==='string'?row:row.url)===url)).toBe(false);assert.equal(writes.length,before+1);await expect(page.getByTestId(testId).locator('tbody tr').filter({hasText:url})).toHaveCount(0);}
 assert.equal(statusReads,reloadedStatusReads,'deleting resolvers does not trigger resolver probes');await page.reload({waitUntil:'networkidle'});for(const [,list,,url] of targets)assert.ok(!store.dnsSettings()[list].some(row=>(typeof row==='string'?row:row.url)===url));assert.ok(writes.every(write=>write.path==='/api/dns/resolvers'));assert.ok(applyCount>=writes.length);assert.deepEqual(errors,[]);
 await page.screenshot({path:'/private/tmp/fg-dns-autosave-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/private/tmp/fg-dns-autosave-mobile.png',fullPage:true});
 console.log('Resolver lists auto-save add/remove/via, preserve draft, rollback errors, block duplicate actions and survive reload; no general Save used.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();if(previousState===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previousState;rmSync(stateDir,{recursive:true,force:true});}

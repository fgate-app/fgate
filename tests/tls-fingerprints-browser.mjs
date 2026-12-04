import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
const dir=mkdtempSync(join(tmpdir(),'fg-fingerprints-browser-')),store=new Store(join(dir,'db.sqlite'));
const profile=store.importProfile({name:'Fingerprint fixture',value:'vless://00000000-0000-4000-8000-000000000001@proxy.example:443?security=tls&sni=proxy.example&fp=safari'});
let calls=0,release,started,failApply=false;const gate=new Promise(resolve=>release=resolve),begun=new Promise(resolve=>started=resolve);
const server=createServer(store,{supervisor:{status:()=>({state:failApply?'running':'unavailable'}),setRoutes:()=>{throw Error('Apply fixture');},diagnoseGateway:async()=>({attempts:[{outcome:'failed',observation:'timeout',stages:[]}],path:{}}),diagnosticFingerprintContext:()=>({binary:'fixture',isCurrent:()=>true})},diagnosticComparison:async()=>({outcome:'unavailable',results:[]}),diagnosticStrategies:async()=>({outcome:'unavailable',results:[]}),diagnosticFingerprints:async({onProgress,isCurrent})=>{
 calls++;assert.ok(isCurrent());const report={state:'running',outcome:'unavailable',results:[{id:'original-before',label:'Original TLS fingerprint',state:'failed'},{id:'firefox',label:'Firefox TLS fingerprint',state:'running'}],recommendations:[]};onProgress(report);started();await gate;return {...report,state:'completed',outcome:'ok',results:report.results.map(row=>({...row,state:row.id==='firefox'?'ok':'failed'})),recommendations:['firefox']};}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base);await page.getByLabel('Username').fill('admin');await page.getByLabel('Password',{exact:true}).fill('Fingerprint browser fixture 12345');await page.getByRole('button',{name:'Create administrator'}).click();await page.getByTestId('overview-dashboard').waitFor();
 await page.goto(base+'/connections',{waitUntil:'networkidle'});const row=page.getByTestId('exit-row').filter({hasText:'Fingerprint fixture'});await row.getByRole('button',{name:'Actions',exact:true}).click();await page.getByRole('menuitem',{name:'Gateway diagnostics',exact:true}).click();
 const dialog=page.getByRole('dialog');await expect(page.getByTestId('diagnostic-settings')).toBeVisible();assert.equal(calls,0);
 for(const name of ['Check gateway server addresses','Check direct uplink','Check TCP and UDP']){const field=dialog.getByRole('switch',{name,exact:true});if(await field.count() && await field.isChecked())await field.click();}
 await dialog.getByTestId('diagnostic-fingerprints-switch').click();
 await dialog.getByTestId('diagnostic-retry').click();await Promise.race([begun,new Promise((_,reject)=>setTimeout(()=>reject(Error('Comparison did not start: '+errors.join(';'))),12000))]);await expect(dialog.locator('[data-kind="tls-fingerprint"][data-state="running"]')).toContainText('Firefox');release();
 await expect(dialog.getByTestId('diagnostic-finding-tls-fingerprints')).toBeVisible();await dialog.getByTestId('diagnostic-finding-tls-fingerprints').locator('summary').click();
 failApply=true;await dialog.getByTestId('fingerprint-apply-firefox').click();await expect(dialog.getByRole('alert')).toContainText('Apply fixture');assert.match(store.profileSnapshot(profile.id).config.config,/"fingerprint":"safari"/);failApply=false;
 await dialog.getByTestId('fingerprint-apply-firefox').click();await expect(dialog.getByTestId('fingerprint-restore')).toBeVisible();assert.match(store.profileSnapshot(profile.id).config.config,/"fingerprint":"firefox"/);
 await dialog.getByTestId('fingerprint-restore').click();await expect(dialog.getByTestId('fingerprint-apply-firefox')).toBeVisible();assert.match(store.profileSnapshot(profile.id).config.config,/"fingerprint":"safari"/);
 store.updateProfile(profile.id,{name:'Changed while viewing results'});await dialog.getByTestId('fingerprint-apply-firefox').click();await expect(dialog.getByRole('alert')).toContainText('stale');assert.match(store.profileSnapshot(profile.id).config.config,/"fingerprint":"safari"/);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/private/tmp/fg-fingerprint-mobile.png',fullPage:true});assert.deepEqual(errors,[]);console.log('Fingerprint option, explicit start, live progress, failed-apply rollback, apply, restore, stale protection and mobile passed.');
}catch(error){console.log('DIALOG',await browser.contexts()[0]?.pages()[0]?.getByRole('dialog').allTextContents());throw error;}finally{release();await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}

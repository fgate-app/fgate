import {createInitialAccount} from './fixtures/initial-account.mjs';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
const records=process.argv[2]==='records',candidate=records?'two-records':'firefox',finding=records?'tls-records':'tls-fingerprints',stage=records?'tls-record':'tls-fingerprint',applyId=records?'record-apply':'fingerprint-apply-firefox',restoreId=records?'record-restore':'fingerprint-restore';
const selected=store=>{const out=JSON.parse(store.profileSnapshot(profile.id).config.config).outbounds[0];return records?(out.streamSettings.finalmask?'two-records':'original'):out.streamSettings.tlsSettings.fingerprint;};
const dir=mkdtempSync(join(tmpdir(),'fg-fingerprints-browser-')),store=new Store(join(dir,'db.sqlite'));
const profile=store.importProfile({name:'Fingerprint fixture',value:'vless://00000000-0000-4000-8000-000000000001@proxy.example:443?security=tls&sni=proxy.example&fp=safari'});
let calls=0,release,started,failApply=false;const gate=new Promise(resolve=>release=resolve),begun=new Promise(resolve=>started=resolve);
const server=createServer(store,{supervisor:{status:()=>({state:failApply?'running':'unavailable'}),setRoutes:()=>{throw Error('Apply fixture');},diagnoseGateway:async()=>({attempts:[{outcome:'failed',observation:'timeout',stages:[]}],path:{}}),diagnosticFingerprintContext:()=>({binary:'fixture',isCurrent:()=>true})},diagnosticComparison:async()=>({outcome:'unavailable',results:[]}),diagnosticStrategies:async()=>({outcome:'unavailable',results:[]}),[records?'diagnosticRecords':'diagnosticFingerprints']:async({onProgress,isCurrent})=>{
 calls++;assert.ok(isCurrent());const report={state:'running',outcome:'unavailable',results:[{id:'original-before',label:records?'Original TLS records':'Original TLS fingerprint',state:'failed'},{id:candidate,label:records?'ClientHello in two TLS records':'Firefox TLS fingerprint',state:'running'}],recommendations:[]};onProgress(report);started();await gate;return {...report,state:'completed',outcome:'ok',results:report.results.map(row=>({...row,state:row.id===candidate?'ok':'failed'})),recommendations:[candidate]};}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('Fingerprint browser fixture 12345');await createInitialAccount(page);await page.getByTestId('overview-dashboard').waitFor();
 await page.goto(base+'/connections',{waitUntil:'networkidle'});const row=page.getByTestId('exit-row').filter({hasText:'Fingerprint fixture'});await row.getByRole('button',{name:'Actions',exact:true}).click();await page.getByRole('menuitem',{name:'Gateway diagnostics',exact:true}).click();
 const dialog=page.getByRole('dialog');await expect(page.getByTestId('diagnostic-settings')).toBeVisible();assert.equal(calls,0);
 for(const name of ['Check gateway server addresses','Check direct uplink','Check TCP and UDP']){const field=dialog.getByRole('switch',{name,exact:true});if(await field.count() && await field.isChecked())await field.click();}
 await dialog.getByTestId(records?'diagnostic-records-switch':'diagnostic-fingerprints-switch').click();
 await dialog.getByTestId('diagnostic-retry').click();await Promise.race([begun,new Promise((_,reject)=>setTimeout(()=>reject(Error('Comparison did not start: '+errors.join(';'))),12000))]);await expect(dialog.locator(`[data-kind="${stage}"][data-state="running"]`)).toContainText(records?'two TLS records':'Firefox');release();
 await expect(dialog.getByTestId('diagnostic-finding-'+finding)).toBeVisible();await dialog.getByTestId('diagnostic-finding-'+finding).locator('summary').click();
 failApply=true;await dialog.getByTestId(applyId).click();await expect(dialog.getByRole('alert')).toContainText('Apply fixture');assert.equal(selected(store),records?'original':'safari');failApply=false;
 await dialog.getByTestId(applyId).click();await expect(dialog.getByTestId(restoreId)).toBeVisible();assert.equal(selected(store),candidate);
 await dialog.getByTestId(restoreId).click();await expect(dialog.getByTestId(applyId)).toBeVisible();assert.equal(selected(store),records?'original':'safari');
 store.updateProfile(profile.id,{name:'Changed while viewing results'});await dialog.getByTestId(applyId).click();await expect(dialog.getByRole('alert')).toContainText('stale');assert.equal(selected(store),records?'original':'safari');
 if(records){
  await dialog.getByTestId('diagnostic-retry').click();await dialog.getByTestId('diagnostic-retry').click();
  await dialog.getByTestId('diagnostic-finding-'+finding).locator('summary').click();await dialog.getByTestId(applyId).click();await expect(dialog.getByTestId(restoreId)).toBeVisible();
  await page.reload({waitUntil:'networkidle'});await page.locator('[data-testid="exit-row"][data-engine="xray"]').getByRole('button',{name:'Actions',exact:true}).click();await page.getByRole('menuitem',{name:'Gateway diagnostics',exact:true}).click();
  await expect(dialog.getByTestId('record-disable')).toBeVisible();await dialog.getByTestId('record-disable').click();await expect(dialog.getByTestId('record-disable')).toHaveCount(0);assert.equal(selected(store),'original');
 }
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/private/tmp/fg-fingerprint-mobile.png',fullPage:true});assert.deepEqual(errors,[]);console.log((records?'Records: ':'Fingerprints: ')+'option, explicit start, live progress, failed-apply rollback, apply, restore, stale protection and mobile passed.');
}catch(error){console.log('DIALOG',await browser.contexts()[0]?.pages()[0]?.getByRole('dialog').allTextContents());throw error;}finally{release();await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}

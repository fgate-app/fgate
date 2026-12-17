import {createInitialAccount} from './fixtures/initial-account.mjs';
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
const dir=mkdtempSync(join(tmpdir(),'fg-async-tables-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
const store=new Store(':memory:'),profile=store.importProfile({name:'Fixture proxy',value:'socks5://192.0.2.1:1080'});
const server=createServer(store,{modulesHelper:async()=>({ok:true,modules:[{id:'mihomo',current:'v99.1.0',state:'current',supported:true}]})});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
let browser;const releases=[];
function gate(){let release;const promise=new Promise(r=>release=r);releases.push(release);return {promise,release};}
try{
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/dns/engine',route=>route.fulfill({json:{engine:{state:'running'},filter:{state:'running',filtering:true,protectionEnabled:true}}}));
 await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('Async table fixture 12345');await createInitialAccount(page);await page.getByTestId('user-menu').waitFor();
 const statusGate=gate(),settingsGate=gate();let statusHeld=false,settingsHeld=false,download=1024;
 await page.route('**/api/status',async route=>{statusHeld=true;await statusGate.promise;await route.continue();});
 await page.route('**/api/settings',async route=>{settingsHeld=true;await settingsGate.promise;await route.continue();});
 await page.route('**/api/profiles/telemetry',route=>route.fulfill({json:{available:true,profiles:{[profile.id]:{available:true,download,upload:0,httpStatus:'ok',ping:100}},groups:{}}}));
 await page.goto(base+'/connections',{waitUntil:'domcontentloaded'});
 const table=page.getByTestId('exit-list'),row=page.getByTestId('exit-row').filter({hasText:'Fixture proxy'});await expect(row).toBeVisible();await expect(table).toHaveAttribute('aria-busy','false');assert.ok(statusHeld && settingsHeld,'profile rows must appear before auxiliary status/settings finish');
 statusGate.release();settingsGate.release();await page.waitForLoadState('networkidle');
 const traffic=row.getByTestId('connection-traffic');await expect(traffic).toContainText('1');const before=await traffic.innerText();
 await table.evaluate(el=>{window.tableRoleWrites=0;window.tableRoleObserver=new MutationObserver(records=>{window.tableRoleWrites+=records.length;});window.tableRoleObserver.observe(el,{subtree:true,attributes:true,attributeFilter:['role']});});
 download=2048;await expect(traffic).not.toHaveText(before);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(await page.evaluate(()=>window.tableRoleWrites),0,'refreshing traffic must not rewrite unchanged table accessibility roles');await page.evaluate(()=>window.tableRoleObserver.disconnect());
 await page.unroute('**/api/status');await page.unroute('**/api/settings');
 const catalog=gate(),zapret=gate();let catalogHeld=false,zapretHeld=false;
 await page.route('**/api/domain-lists',async route=>{catalogHeld=true;await catalog.promise;await route.fulfill({json:{loaded:true,ref:'abcdef0123456789',presets:[]}});});
 await page.route('**/api/zapret/status',async route=>{zapretHeld=true;await zapret.promise;await route.fulfill({json:{ok:true,running:true,nftables:true}});});
 await page.goto(base+'/settings/modules',{waitUntil:'domcontentloaded'});
 const moduleTable=page.getByTestId('module-list'),mihomo=moduleTable.getByTestId('module-row').filter({hasText:'mihomo'});await expect(mihomo.getByTestId('module-version')).toContainText('v99.1.0');await expect(moduleTable).toHaveAttribute('aria-busy','false');assert.ok(catalogHeld && zapretHeld,'module rows must not wait for domain lists or zapret');
 catalog.release();const preset=page.getByTestId('library-list').getByTestId('module-row').filter({hasText:'Domain presets'});await expect(preset.getByTestId('module-version')).toContainText('abcdef0');
 zapret.release();await expect(moduleTable.getByTestId('module-row').filter({hasText:'zapret2'}).getByTestId('module-status')).toHaveText('Active');
 assert.deepEqual(errors,[]);console.log('Async tables: profile/module rows appear before gated auxiliary requests; later cells update independently; telemetry changes without redundant role writes.');
}finally{for(const release of releases)release();await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;rmSync(dir,{recursive:true,force:true});}

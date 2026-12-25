import {createInitialAccount} from './fixtures/initial-account.mjs';
import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
const folder=mkdtempSync(join(tmpdir(),'fg-client-name-browser-')),file=join(folder,'dnsmasq.leases');
const lease='9999999999 aa:bb:cc:dd:ee:ff 10.20.0.115 android-native *\n';writeFileSync(file,lease);
process.env.FREEDOMGATE_LEASE_FILE=file;
const {createServer}=await import('../server/index.js');
const transitIp='192.0.2.24',supervisor={networkSetup:{client:{enabled:false},transit:{enabled:true,mode:'manual',subnets:['192.0.2.0/24']}},status:()=>({state:'unavailable'}),architecturePaths:()=>({available:true,paths:[{sourceIP:transitIp}]})};
const store=new Store(':memory:'),server=createServer(store,{supervisor,resourceFetch:async()=>{throw Error('Fixture offline.');}});
store.renameTransitClient({ip:'192.0.2.25',hostname:'Named offline device'});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
try{
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
  try{
   const page=await browser.newPage({viewport:{width:1280,height:850}}),errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.addInitScript(()=>localStorage.setItem('fg.locale','en'));
   await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('Client name fixture 12345');
   const setup=page.getByTestId('setup-wizard');
   if(await setup.isVisible())await createInitialAccount(page);else await page.getByRole('button',{name:'Sign in',exact:true}).click();
   await page.getByTestId('user-menu').waitFor();await page.goto(base+'/clients',{waitUntil:'networkidle'});
   const offline=page.getByTestId('client-row').filter({hasText:'192.0.2.25'});
   await expect(offline.locator('strong')).toHaveText('Named offline device');await expect(offline.getByTestId('client-offline')).toHaveAttribute('aria-label','Offline');
   await page.reload({waitUntil:'networkidle'});await expect(offline.locator('strong')).toHaveText('Named offline device');await expect(offline.getByTestId('client-offline')).toHaveAttribute('aria-label','Offline');
   for(const mobile of [false,true]){
    await page.setViewportSize(mobile?{width:390,height:700}:{width:1280,height:850});
    const row=page.getByTestId('client-row').filter({hasText:'10.20.0.115'});await row.getByRole('button',{name:'Actions',exact:true}).click();
    await page.getByRole('menuitem',{name:'Edit',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Static address',exact:true}),name=dialog.getByLabel('Client',{exact:true});
    await expect(name).toBeEditable();await expect(dialog.getByLabel('Hostname',{exact:true})).toHaveCount(0);
    const value=(engine===chromium?'Телефон Ильи':'Living room phone')+(mobile?' mobile':' desktop');
    await name.fill(value);assert.equal(await dialog.getByRole('switch',{name:'Track device state',exact:true}).isChecked(),store.deviceTracking().some(row=>row.id==='mac:aa:bb:cc:dd:ee:ff'));await dialog.getByRole('switch',{name:'Track device state',exact:true}).setChecked(true);await dialog.getByTestId('dialog-save-static').click();await expect(dialog).not.toBeVisible();await expect(row.locator('strong')).toHaveText(value);
    await page.reload({waitUntil:'networkidle'});await expect(row.locator('strong')).toHaveText(value);
    assert.equal(store.staticLease('aa:bb:cc:dd:ee:ff').hostname,value);assert.equal(readFileSync(file,'utf8'),lease);
    await expect(page.getByTestId('client-list').getByRole('columnheader',{name:'Static address',exact:true})).toHaveCount(0);
    const routed=page.getByTestId('client-row').filter({hasText:transitIp});
    await routed.locator('strong').click();
    const rename=page.getByRole('dialog',{name:'Rename',exact:true});
    await expect(rename.getByLabel('MAC address',{exact:true})).toHaveCount(0);await expect(rename.getByLabel('IP address',{exact:true})).toBeDisabled();
    assert.equal(await rename.getByRole('switch',{name:'Track device state',exact:true}).isChecked(),store.deviceTracking().some(row=>row.id==='ip:'+transitIp));await rename.getByRole('switch',{name:'Track device state',exact:true}).setChecked(true);await rename.getByLabel('Client',{exact:true}).fill('Routed '+value);await rename.getByTestId('dialog-save-static').click();await expect(rename).not.toBeVisible();
    await expect(routed.locator('strong')).toHaveText('Routed '+value);await page.reload({waitUntil:'networkidle'});await expect(routed.locator('strong')).toHaveText('Routed '+value);
    await routed.getByRole('button',{name:'Actions',exact:true}).click();await expect(page.getByRole('menuitem').first()).toHaveText('Edit');await page.getByRole('menuitem',{name:'Edit',exact:true}).click();await expect(rename).toBeVisible();await expect(rename.getByRole('switch',{name:'Track device state',exact:true})).toBeChecked();await rename.getByRole('button',{name:'Cancel',exact:true}).click();
    await row.locator('strong').click();await expect(page.getByRole('dialog',{name:'Static address',exact:true})).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    const auth=await (await page.request.get(base+'/api/auth/session')).json();
    const existing=store.deviceRoutes().find(device=>device.identifier==='aa:bb:cc:dd:ee:ff');
    const route=await page.request.fetch(base+'/api/routes/devices'+(existing?'/'+existing.id:''),{method:existing?'PUT':'POST',headers:{'x-csrf-token':auth.csrf},data:{name:'Fixture phone route',identifier:'aa:bb:cc:dd:ee:ff',routeId:store.profiles().find(profile=>profile.engine==='direct').id}});
    assert.ok(route.ok());assert.equal(store.staticLease('aa:bb:cc:dd:ee:ff').hostname,value);
    await page.reload({waitUntil:'networkidle'});await expect(row.locator('strong')).toHaveText(value);
   }
   assert.deepEqual(errors,[]);console.log(engine.name()+': editable client name, no duplicate hostname, real API save/reload, device route creation/update and unchanged DHCP lease passed.');
  }finally{await browser.close();}
 }
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();rmSync(folder,{recursive:true,force:true});}

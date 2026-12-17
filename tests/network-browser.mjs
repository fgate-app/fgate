import {createInitialAccount} from './fixtures/initial-account.mjs';
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const folder=mkdtempSync(join(tmpdir(),'fg-mobile-')),child=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:'18884',FREEDOMGATE_DB:join(folder,'db.sqlite')},stdio:['ignore','pipe','pipe']});let browser;
try{
 await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',()=>reject(Error('Server failed')));});
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:390,height:844}}),base='http://127.0.0.1:18884',errors=[];page.on('pageerror',error=>errors.push(error.message));
 let setup={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'fgate',password:'testpass123',subnet:'10.20.0.1/24'}},saved=0,applied=0,fail=false;
 const interfaces=[{name:'eth0',type:'ethernet',state:'up',carrier:true},{name:'wlan0',type:'wifi',state:'up',carrier:true}];
 let trafficCalls=0;
 await page.route('**/api/network/traffic',route=>{trafficCalls++;return route.fulfill({json:{interfaces:{eth0:{receiveRate:2048*trafficCalls,transmitRate:1024},wlan0:{receiveRate:512,transmitRate:4096}}}});});
 await page.route('**/api/network',async route=>{
  if(route.request().method()==='PUT'){saved++;setup=route.request().postDataJSON();}
  await route.fulfill({json:{setup,interfaces,plan:[],warnings:[]}});
 });
 await page.route('**/api/network/apply',async route=>{
  applied++;assert.equal(route.request().method(),'POST');
  if(fail)return route.fulfill({status:502,json:{error:'Test helper unavailable'}});
  setup=route.request().postDataJSON();await route.fulfill({json:{setup,plan:[],warnings:['Test warning']}});
 });
 await page.goto(base,{waitUntil:'networkidle'});await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('test password 12345');await createInitialAccount(page);await page.getByTestId('overview-dashboard').waitFor();
 await page.goto(base+'/settings/network',{waitUntil:'networkidle'});
 await page.getByLabel('SSID',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('DHCP from',{exact:true}).inputValue(),'10.10.0.100','old record has editable defaults');
 await page.getByLabel('SSID',{exact:true}).fill('fgate test');
 const password=page.getByLabel('Wi-Fi password',{exact:true});
 assert.equal(await password.getAttribute('type'),'password');
 const eyeBounds=await page.getByRole('button',{name:'Show password',exact:true}).boundingBox();assert.equal(eyeBounds.width,24);assert.equal(eyeBounds.height,24);
 await page.getByRole('button',{name:'Show password',exact:true}).click();assert.equal(await password.getAttribute('type'),'text');
 await page.getByRole('button',{name:'Hide password',exact:true}).click();assert.equal(await password.getAttribute('type'),'password');
 assert.equal(await page.getByTestId('network-summary').count(),0);
 assert.equal(await page.getByTestId('network-topology').count(),0);
 assert.equal(await page.locator('.dns-actions button').count(),1);
 await page.getByRole('switch',{name:'Enable wired network',exact:true}).check();
 await page.getByRole('tablist',{name:'Wired port',exact:true}).getByRole('tab',{name:/eth0/}).click();
 await page.getByLabel('VLAN ID (optional)',{exact:true}).fill('20');
 assert.equal(await page.getByLabel('Wired client subnet',{exact:true}).inputValue(),'10.30.0.1/24');
 assert.equal(applied,0);assert.equal(saved,0);
 await page.getByRole('button',{name:'Save and apply',exact:true}).click();
 assert.equal(setup.wired.enabled,true);assert.equal(setup.wired.vlanId,'20');assert.equal(setup.client.subnet,'10.20.0.1/24');

 await page.getByText('Test warning',{exact:true}).waitFor();assert.equal(applied,1);assert.equal(saved,0);
 await page.getByRole('switch',{name:'Enable transit gateway',exact:true}).check();
 await page.getByLabel('Return gateway',{exact:true}).fill('192.168.1.1');
 assert.equal(await page.getByTestId('transit-settings').locator('input.tag-input').count(),0,'automatic mode needs no subnet input');
 await page.getByRole('combobox',{name:'Default transit route',exact:true}).click();await page.getByRole('option',{name:/Auto/}).click();
 await page.getByRole('button',{name:'Save and apply',exact:true}).click();assert.equal(setup.transit.enabled,true);assert.equal(setup.transit.returnGateway,'192.168.1.1');assert.equal(setup.transit.mode,'auto');assert.deepEqual(setup.transit.subnets,[]);assert.equal(setup.transit.routeId,'builtin-auto');assert.equal(setup.client.subnet,'10.20.0.1/24');assert.equal(setup.wired.enabled,true);
 await page.getByRole('switch',{name:'Restrict transit client subnets',exact:true}).check();
 const transitInput=page.getByTestId('transit-settings').locator('input.tag-input');await transitInput.fill('192.168.1.0/24');await transitInput.press('Enter');
 await page.getByRole('button',{name:'Save and apply',exact:true}).click();assert.equal(setup.transit.mode,'manual');assert.deepEqual(setup.transit.subnets,['192.168.1.0/24']);
 await page.getByRole('switch',{name:'Restrict transit client subnets',exact:true}).uncheck();await page.getByRole('button',{name:'Save and apply',exact:true}).click();assert.equal(setup.transit.mode,'auto');assert.equal(await page.getByTestId('transit-settings').locator('input.tag-input').count(),0);

 assert.ok(await page.getByRole('tablist',{name:'Uplink',exact:true}).getByRole('tab',{name:/eth0/}).isVisible(),'apply retains interface inventory');
 assert.equal(await page.getByRole('combobox',{name:'Client type',exact:true}).count(),0);assert.equal(await page.getByRole('tablist',{name:'Client network',exact:true}).getByRole('tab').count(),1);assert.ok(await page.getByRole('tablist',{name:'Client network',exact:true}).getByRole('tab',{name:/wlan0/}).isVisible());
 assert.equal(await page.getByLabel('SSID',{exact:true}).inputValue(),'fgate test');
 const wireless=page.getByRole('switch',{name:'Enable wireless network',exact:true});assert.equal(await wireless.isChecked(),true,'legacy settings keep wireless enabled');
 await wireless.uncheck();assert.equal(await page.getByLabel('SSID',{exact:true}).count(),0);await page.getByRole('button',{name:'Save and apply',exact:true}).click();await page.getByText('Test warning',{exact:true}).waitFor();assert.equal(setup.client.enabled,false);assert.equal(setup.client.ssid,'fgate test');assert.equal(setup.wired.enabled,true);assert.equal(setup.transit.enabled,true);
 await wireless.check();assert.equal(await page.getByLabel('SSID',{exact:true}).inputValue(),'fgate test');await page.getByRole('button',{name:'Save and apply',exact:true}).click();assert.equal(setup.client.enabled,true);
 fail=true;await page.getByLabel('SSID',{exact:true}).fill('unsaved draft');await page.getByRole('button',{name:'Save and apply',exact:true}).click();await page.getByText('Test helper unavailable',{exact:true}).waitFor();assert.equal(await page.getByLabel('SSID',{exact:true}).inputValue(),'unsaved draft');assert.equal(await page.getByTestId('network-summary').count(),0);
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.waitForTimeout(80);
  assert.equal(await page.getByTestId('network-summary').count(),0);
  const form=await page.locator('.network-settings').boundingBox(),layout=await page.locator('.network-layout').boundingBox();
  assert.ok(Math.abs(form.width-layout.width)<1,'network form uses full available width');
 }

 const inputBounds=await password.boundingBox(),wrapperBounds=await page.locator('.password-input').boundingBox();assert.equal(wrapperBounds.height,inputBounds.height,'password has no inline baseline gap');assert.equal(await page.locator('.password-toggle').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'/tmp/fg-network-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/fg-network-mobile.png',fullPage:true});
 const savedClient=structuredClone(setup.client),wifi=interfaces.pop();
 await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'Wired client network',exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Wireless client network',exact:true}).count(),0);assert.equal(await page.getByLabel('SSID',{exact:true}).count(),0);assert.deepEqual(setup.client,savedClient,'hiding absent Wi-Fi must preserve saved client settings');
 setup.client={...savedClient,type:'ethernet',interface:'eth0'};await page.reload({waitUntil:'networkidle'});await page.getByLabel('Client subnet',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Wireless client network',exact:true}).count(),0);
 setup.client=savedClient;interfaces.push({...wifi,state:'down',carrier:false});await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'Wireless client network',exact:true}).waitFor();assert.ok(await page.getByLabel('SSID',{exact:true}).isVisible(),'a present but disconnected Wi-Fi adapter still allows wireless setup');
 interfaces[interfaces.length-1]=wifi;
 const session=await(await page.request.get(base+'/api/auth/session')).json();
 await page.route('**/api/auth/session',route=>route.fulfill({json:{...session,user:{...session.user,role:'viewer'},permissions:[]}}));
 await page.reload({waitUntil:'networkidle'});await page.getByLabel('SSID',{exact:true}).waitFor();
 assert.equal(await page.locator('.network-settings input:not(:disabled)').count(),0);assert.equal(await page.locator('.network-settings button:not(:disabled):not(.field-help-trigger):not(.accordion-toggle)').count(),0);
 assert.equal(trafficCalls,0,'network settings no longer poll traffic for a removed diagram');
 assert.deepEqual(errors,[]);console.log('Network legacy settings, save/apply, inventory, conditional fields, failed apply draft and responsive form passed.');
}finally{await browser?.close();child.kill();await new Promise(resolve=>child.once('exit',resolve));rmSync(folder,{recursive:true,force:true});}

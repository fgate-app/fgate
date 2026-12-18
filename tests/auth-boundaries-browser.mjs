import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {createServer} from '../server/index.js';
const dir=mkdtempSync(join(tmpdir(),'fg-network-secrets-browser-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
const store=new Store(':memory:'),auth=new Auth(store.db),password='Synthetic browser account password',wifiPassword='synthetic-wireless-password';
let browser,server;
try{
 await auth.create({username:'owner',password},true);await auth.create({username:'viewer',password,role:'viewer'});
 const limited=await auth.create({username:'limited',password,role:'admin'});auth.update(limited.id,{sectionAccess:{settings:{view:true,edit:false}}});
 const setup={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',enabled:true,ssid:'Synthetic Wi-Fi',password:wifiPassword,subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};
 const interfaces=[{name:'eth0',type:'ethernet',state:'up',carrier:true},{name:'wlan0',type:'wifi',state:'up',carrier:true}];store.updateNetworkSettings(setup,interfaces);
 server=createServer(store,{interfaces:()=>interfaces,resourceFetch:async()=>{throw Error('Synthetic fixture offline.');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'chrome',headless:true});
 for(const username of ['owner','viewer','limited']){
  const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);await page.getByLabel('Username',{exact:true}).fill(username);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('.shell').waitFor();
  const networkResponse=page.waitForResponse(response=>response.url()===base+'/api/network' && response.request().method()==='GET');await page.goto(base+'/settings/network');
  const data=await(await networkResponse).json(),field=page.getByLabel('Wi-Fi password',{exact:true});await expect(field).toBeVisible();
  if(username==='owner'){await expect(field).toHaveValue(wifiPassword);await expect(field).toBeEnabled();await expect(page.getByRole('button',{name:'Save and apply',exact:true})).toBeEnabled();}
  else{assert.ok(!JSON.stringify(data).includes(wifiPassword));await expect(field).toHaveValue('');await expect(field).toBeDisabled();await expect(page.getByRole('button',{name:'Save and apply',exact:true})).toBeDisabled();}
  assert.equal(store.networkSettings().client.password,wifiPassword);assert.deepEqual(errors,[]);await context.close();
 }
 console.log('Network secrets: owner can edit; viewer and restricted administrator receive no Wi-Fi password and cannot save; stored password preserved.');
}finally{await browser?.close();if(server){await new Promise(resolve=>server.close(resolve));await server.cleanup;}store.close();rmSync(dir,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}

// Render README images from an isolated database. Never connect to a real device.
import {siNetflix,siTelegram,siYoutube,siDiscord} from 'simple-icons';
import {chromium,expect} from '@playwright/test';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {updateDomainLists} from '../server/domain-lists.js';
const locale=process.argv[2]||'en';assert.ok(['en','ru'].includes(locale));
const label=(en,ru)=>locale==='ru'?ru:en;
const folder=mkdtempSync(join(tmpdir(),'fg-readme-')),oldState=process.env.FREEDOMGATE_STATE_DIR;
process.env.FREEDOMGATE_STATE_DIR=folder;
const output=resolve('docs/images');mkdirSync(output,{recursive:true});
const store=new Store(join(folder,'demo.sqlite'));
let browser,server;
try{
 await updateDomainLists({sources:{youtube:'youtube.com\nyoutu.be\ngooglevideo.com\nytimg.com',telegram:'telegram.org\nt.me\ntelegram.me',netflix:'netflix.com\nnetflix.net\nnflxvideo.net',discord:'discord.com\ndiscord.gg\ndiscordapp.net'}});
 const specs=[[label('Berlin · Primary','Берлин · Основной'),'DE','Germany','Berlin','203.0.113.10',34],[label('Amsterdam · Backup','Амстердам · Резерв'),'NL','Netherlands','Amsterdam','203.0.113.20',48],[label('New York · Outline','Нью-Йорк · Outline'),'US','United States','New York','198.51.100.30',112]];
 const proxies=specs.map(([name],index)=>store.importProfile({name,value:index===2?'ss://YWVzLTI1Ni1nY206ZGVtby1vbmx5@198.51.100.30:443#Outline':`vless://00000000-0000-4000-8000-000000000001@${specs[index][4]}:443?security=none#${encodeURIComponent(name)}`}));
 const group=store.saveConnectionGroup(null,{name:label('Europe','Европа'),members:proxies.slice(0,2).map(p=>p.id)});
 const video=store.addRouteGroup({name:'YouTube',entries:[],presetIds:['youtube'],routeId:group.id});
 store.addRouteGroup({name:'Telegram',entries:[],presetIds:['telegram'],routeId:proxies[0].id});
 store.addRouteGroup({name:'Netflix',entries:[],presetIds:['netflix'],devices:['192.0.2.23'],routeId:proxies[1].id});
 store.addRouteGroup({name:'Discord',entries:[],presetIds:['discord'],routeId:group.id});
 const clients=[[label('Laptop','Ноутбук'),'192.0.2.21'],[label('Phone','Телефон'),'192.0.2.22'],[label('TV','Телевизор'),'192.0.2.23']].map(([hostname,ip],index)=>({hostname,ip,mac:`02:00:00:00:00:0${index+1}`,online:true}));
 for(const client of clients)store.pinStaticLease(client);
 const telemetry=()=>({available:true,profiles:Object.fromEntries(store.profiles().map(p=>{
  const index=proxies.findIndex(row=>row.id===p.id),spec=specs[index];
  return [p.id,{available:!!spec||p.engine==='direct'||p.engine==='zapret',httpStatus:spec||['direct','zapret'].includes(p.engine)?'ok':'unmeasured',ping:spec?.[5]||9,download:spec?2450000:0,upload:spec?180000:0,udp:{status:spec?'ok':'unmeasured',delay:spec?.[5]||null},location:spec?{status:'ok',countryCode:spec[1],country:spec[2],city:spec[3],provider:'Example Transit',asn:'AS64500',ip:spec[4]}:p.engine==='direct'||p.engine==='zapret'?{status:'ok',countryCode:'RU',country:'Russia',city:'Москва',provider:'Example ISP',asn:'AS64501',ip:'192.0.2.1'}:null}];
 })),groups:{[group.id]:{selectedId:proxies[0].id,httpStatus:'ok',ping:34},auto:{selectedId:proxies[0].id,httpStatus:'ok',ping:34}}});
 const supervisor={status:()=>({state:'running',xray:{state:'running'},ssRelay:{state:'running'},torInstalled:true,lanternInstalled:true,gephInstalled:true}),telemetry:async()=>telemetry(),architecturePaths:()=>({available:true,sampledAt:new Date().toISOString(),paths:clients.map(client=>({routeKind:'groups',routeId:video.id,sourceIP:client.ip,chains:[],downloadRate:1200000,uploadRate:80000}))}),routeTraffic:()=>({available:false}),controller:async()=>({connections:[],uploadTotal:0,downloadTotal:0})};
 server=createServer(store,{supervisor,interfaces:()=>[{name:'eth0',type:'ethernet',carrier:true,addresses:['192.0.2.2/24']}],networkTraffic:async()=>({interfaces:{eth0:{receiveRate:3600000,transmitRate:240000}}}),filter:{status:()=>({state:'running',filtering:true}),userRules:async()=>[]}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1600,height:1040},deviceScaleFactor:1,serviceWorkers:'block'}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 // All visible addresses are RFC 5737 documentation addresses. No external traffic.
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.protocol==='http:'&&url.origin===base)return route.continue();if(['data:','blob:'].includes(url.protocol))return route.continue();return route.abort();});
 // Serve packaged brand artwork locally, without fetching icons from a real network.
 const icons={netflix:siNetflix,telegram:siTelegram,youtube:siYoutube,discord:siDiscord};
 await page.route('**/api/service-icons/**',route=>{const id=new URL(route.request().url()).pathname.split('/').pop().replace(/\.svg$/,''),icon=icons[id];return icon?route.fulfill({contentType:'image/svg+xml',body:icon.svg.replace('<svg ',`<svg fill="#${icon.hex}" `)}):route.fulfill({status:404,body:''});});
 await page.route('**/api/dashboard/architecture',async route=>{const response=await route.fetch(),data=await response.json();data.clients=clients;await route.fulfill({json:data});});
 await page.goto(base);await page.getByLabel('Username').fill('demo');await page.getByLabel('Password',{exact:true}).fill('Local screenshot fixture only 12345');await page.getByRole('button',{name:'Create administrator'}).click();await page.getByTestId('overview-dashboard').waitFor();
 await page.evaluate(locale=>{localStorage.setItem('fg.locale',locale);localStorage.setItem('fg.theme','dark');},locale);await page.reload({waitUntil:'networkidle'});await page.locator('.architecture-node').first().waitFor();
 await page.getByRole('button',{name:label('Fit graph','Показать всю схему'),exact:true}).click();await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(500);
 await page.screenshot({path:join(output,`network-map-${locale}.png`),animations:'disabled'});
 await page.goto(base+'/connections',{waitUntil:'networkidle'});await expect(page.getByTestId('exit-row').filter({hasText:label('Berlin','Берлин')})).toContainText('203.0.113.10');
 const text=await page.locator('main').innerText();for(const ip of text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g)||[])assert.ok(/^(192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(ip),'Unexpected public address in gateway screenshot: '+ip);
 await page.screenshot({path:join(output,`gateways-${locale}.png`),animations:'disabled'});
 await page.getByRole('button',{name:label('Rules','Правила'),exact:true}).click();
 for(const name of ['Netflix','Telegram','YouTube','Discord']){
  const row=page.getByTestId('route-group-row').filter({has:page.locator('.rule-name strong').filter({hasText:new RegExp('^'+name+'$')})});
  await expect(row.locator('.rule-service-icon img')).toHaveCount(1);
  await expect.poll(()=>row.locator('.rule-service-icon img').evaluate(image=>image.complete && image.naturalWidth>0)).toBe(true);
 }
 await page.screenshot({path:join(output,`domain-ip-rules-${locale}.png`),animations:'disabled'});
 await page.getByTestId('route-group-row').filter({hasText:'YouTube'}).locator('.name-cell').click();
 const dialog=page.getByRole('dialog');await expect(dialog.getByTestId('route-entry-tags')).toContainText('YouTube');
 const input=dialog.getByTestId('route-entry-tags').locator('input.tag-input');
 for(const value of ['198.51.100.0/24','exclude:studio.youtube.com']){await input.fill(value);await input.press('Enter');}
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);
 await page.screenshot({path:join(output,`domain-ip-rule-editor-${locale}.png`),animations:'disabled'});
 assert.deepEqual(errors,[]);console.log('Created four README screenshots using isolated mock data and documentation-only gateway addresses.');
}finally{
 await browser?.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await server.cleanup;}store.close();rmSync(folder,{recursive:true,force:true});if(oldState===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=oldState;
}

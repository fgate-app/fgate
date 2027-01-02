import {PNG} from 'pngjs';
import {AccessPointService} from '../server/access-points/service.js';
import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';import {Auth} from '../server/auth.js';import {createServer} from '../server/index.js';
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="red"/></svg>';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
for(const engine of [chromium,webkit]){
 const dir=mkdtempSync(join(tmpdir(),'fg-rule-icons-')),store=new Store(':memory:');await new Auth(store.db).create({username:'admin',password:'test icons password'},true);
 const gateway=store.importProfile({value:'socks5://fixture.example:1080#Fixture'});
 for(const [name,entries] of [['Weather underground',['wunderground.com','second.example.com']],['Myheritage',['myheritage.com','second.example.com']],['Netcraze',['netcraze.ru','second.example.com']],['Failed brand favicon',['github.com']],['Tuya',['tuya.com','iot.tuyaeu.com']],['VK',['vk.com']],['Wikipedia',['wikipedia.org']],['All unknown',['foo.invalid','bar.invalid','baz.invalid']],['Mixed unknown',['youtube.com','foo.invalid','bar.invalid']],['All failed',['twitch.tv','reddit.com']],['Mixed failed',['youtube.com','twitch.tv','reddit.com']],['Single',['youtube.com']],['Folder',['youtube.com','telegram.org','netflix.com','spotify.com']],['Unknown',['192.0.2.1']],['Failed',['twitch.tv']]])store.addRouteGroup({name,entries,routeId:gateway.id});
 const server=createServer(store,{accessPoints:new AccessPointService(store,{stateDir:dir}),telegramOptions:{stateDir:dir},iconOptions:{stateDir:dir},domainListUpdate:async()=>({ok:true})});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});const ruleRow=name=>page.getByTestId('route-group-row').filter({has:page.locator('.rule-name strong').filter({hasText:new RegExp('^'+name+'$')})});let releaseImages;const imagesReady=new Promise(r=>releaseImages=r);await page.route('**/api/service-icons/**',async route=>{await imagesReady;return /\/(?:twitch|reddit|simple-icons--github)\./.test(route.request().url())?route.fulfill({status:503,body:'Unavailable'}):route.fulfill({status:200,headers:{'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"},contentType:route.request().url().endsWith('.svg')?'image/svg+xml':'image/png',body:route.request().url().endsWith('.svg')?svg:png});});
  const faviconRequests=[];await page.route('**/api/rule-favicons/**',route=>{faviconRequests.push(route.request().url());return /\/(wunderground\.com|myheritage\.com|netcraze\.ru|github\.com)$/.test(route.request().url())?route.fulfill({contentType:'image/png',body:png}):route.fulfill({status:503,body:'Unavailable'});});
  await page.route('**/api/routes',async route=>{const response=await route.fetch(),data=await response.json();data.adguard={available:true,protectionEnabled:true};data.subscriptions=[{url:'https://fixture.invalid/list',enabled:true}];for(const rule of data.groups || [])if(rule.name==='Wikipedia')Object.assign(rule,{presetIds:['wikimedia'],presets:[{id:'wikimedia',label:'wikimedia',entries:['mediawiki.org','w.wiki','wikimedia.org','wikipedia.org']}],manualEntries:[]});await route.fulfill({response,json:data});});
  await page.goto(base);await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('test icons password');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Overview'}).waitFor();await page.goto(base+'/routes/domains');await ruleRow('Single').waitFor();assert.equal(await ruleRow('AdGuard Home').count(),0);assert.equal(await ruleRow('Unknown').locator('.rule-service-icon path').getAttribute('d'),(await import('@mdi/js')).mdiWeb);await ruleRow('Single').locator('.name-cell').click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('dialog').locator('.dialog-close').click();releaseImages();
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   for(const name of ['Tuya','VK','Wikipedia','All unknown','Mixed unknown','All failed','Mixed failed','Single','Folder','Unknown','Failed']){
    const row=ruleRow(name),tile=row.locator('.rule-service-icon');await tile.scrollIntoViewIfNeeded();await expect(tile).toBeVisible();const size=await tile.boundingBox();assert.equal(size.width,40);assert.equal(size.height,40);
    const toggle=await row.locator('.toggle-cell').boundingBox(),label=await row.locator('.rule-name strong').boundingBox();assert.ok(toggle.x< size.x && size.x<label.x,'switch → icon → name');
   }
   await expect(ruleRow('Tuya').locator('img')).toHaveAttribute('src',/\/tuya-smart-inc\.svg$/);
   for(const [name,id] of [['VK','vk'],['Wikipedia','wikipedia']])await expect(ruleRow(name).locator('img')).toHaveAttribute('src',new RegExp('/simple-icons--'+id+'\\.svg$'));
   await expect.poll(()=>ruleRow('Single').locator('img').evaluate(i=>i.naturalWidth)).toBe(24);
   await expect(ruleRow('Folder').locator('.rule-service-icon-cell')).toHaveCount(4);
   await expect(ruleRow('Unknown').locator('.rule-service-icon.is-placeholder')).toHaveCount(1);
   await expect(ruleRow('Failed').locator('.rule-service-icon.is-placeholder')).toHaveCount(1);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow');
  }
  for(const name of ['All unknown','All failed']){const tile=ruleRow(name).locator('.rule-service-icon');await tile.scrollIntoViewIfNeeded();await expect(tile.locator('.rule-service-icon-cell')).toHaveCount(1);await expect(tile.locator('img')).toHaveCount(0);const size=await tile.locator('.app-icon').boundingBox();assert.deepEqual([size.width,size.height],[24,24]);await expect(tile).not.toHaveClass(/is-group/);}
  for(const name of ['Mixed unknown','Mixed failed']){const tile=ruleRow(name).locator('.rule-service-icon');await tile.scrollIntoViewIfNeeded();await expect(tile.locator('.rule-service-icon-cell')).toHaveCount(2);await expect(tile.locator('.app-icon')).toHaveCount(1);await expect(tile.locator('img')).toHaveCount(1);}
  for(const [name,domain] of [['Weather underground','wunderground.com'],['Myheritage','myheritage.com'],['Netcraze','netcraze.ru'],['Failed brand favicon','github.com']]){
   const image=ruleRow(name).locator('.rule-service-icon img');await image.scrollIntoViewIfNeeded();await expect(image).toHaveAttribute('src','/api/rule-favicons/v1/'+domain);await expect.poll(()=>image.evaluate(i=>i.naturalWidth)).toBe(1);
   assert.equal(faviconRequests.filter(url=>url.endsWith('/'+domain)).length,1);assert.ok(!faviconRequests.some(url=>url.endsWith('/second.example.com')));
  }
  await page.screenshot({path:'/private/tmp/fg-favicon-'+engine.name()+'.png',animations:'disabled'});
  const ratios=await ruleRow('Single').locator('.rule-service-icon img').evaluate(i=>{const a=i.getBoundingClientRect(),b=i.parentElement.getBoundingClientRect();return [a.width/b.width,a.height/b.height];});assert.deepEqual(ratios,[.65,.65]);
  const centres=await ruleRow('Single').evaluate(row=>[row.querySelector('.switch-track'),row.querySelector('.rule-service-icon'),...row.querySelectorAll('.route-row-actions button')].map(e=>{const r=e.getBoundingClientRect();return r.y+r.height/2;}));assert.ok(Math.max(...centres)-Math.min(...centres)<1,JSON.stringify(centres));
  for(const [theme,alpha] of [['light',255],['dark',255]]){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);const actual=await ruleRow('Single').locator('.rule-service-icon').evaluate(e=>{const c=document.createElement('canvas'),x=c.getContext('2d');x.fillStyle=getComputedStyle(e).backgroundColor;x.fillRect(0,0,1,1);return x.getImageData(0,0,1,1).data[3];});assert.ok(Math.abs(actual-alpha)<=1,JSON.stringify({theme,actual,expected:alpha,style:await ruleRow('Single').locator('.rule-service-icon').evaluate(e=>({background:getComputedStyle(e).backgroundColor,base:getComputedStyle(e).getPropertyValue('--rule-icon-base'),root:document.documentElement.dataset.theme}))}));}
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   for(const name of ['Single','VK','Wikipedia','All unknown','Mixed unknown','Folder']){
    const tile=ruleRow(name).locator('.rule-service-icon');await tile.scrollIntoViewIfNeeded();
    const values=await tile.evaluate(e=>{const token=(name,prop)=>{const s=document.createElement('span');s.style[prop]='var('+name+')';e.append(s);const value=getComputedStyle(s)[prop];s.remove();return value;};const cell=e.querySelector('.is-monochrome'),icon=e.querySelector('.app-icon');return {background:getComputedStyle(e).backgroundColor,expectedBackground:token('--color-secondary-active','backgroundColor'),foreground:token('--color-on-secondary','color'),glyph:icon && getComputedStyle(icon).color,mask:cell && getComputedStyle(cell).maskImage,maskColor:cell && getComputedStyle(cell).backgroundColor,imageOpacity:e.querySelector('img') && getComputedStyle(e.querySelector('img')).opacity};});
    if(theme==='dark'){assert.equal(values.background,values.expectedBackground);if(values.glyph)assert.equal(values.glyph,values.foreground);if(name==='VK'||name==='Wikipedia'){assert.ok(values.mask.includes('simple-icons--'));assert.equal(values.maskColor,values.foreground);assert.equal(values.imageOpacity,'0');}else if(name==='Single')assert.equal(values.imageOpacity,'1');}
    else if(name==='VK'||name==='Wikipedia')assert.equal(values.imageOpacity,'1');
   }
   const image=ruleRow('VK').locator('img');await image.scrollIntoViewIfNeeded();await expect.poll(()=>image.evaluate(i=>i.naturalWidth)).toBe(24);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const r=await image.boundingBox();
   const expected=theme==='light'?[255,0,0]:await image.evaluate(i=>{const c=document.createElement('canvas'),x=c.getContext('2d');x.fillStyle=getComputedStyle(i.parentElement).backgroundColor;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data].slice(0,3);});await expect.poll(async()=>[...PNG.sync.read(await page.screenshot({clip:{x:r.x+r.width/2,y:r.y+r.height/2,width:1,height:1}})).data].slice(0,3)).toEqual(expected);
  }
  await ruleRow('Single').locator('.rule-service-icon').click();await expect(page.getByRole('dialog')).toBeVisible();
  console.log(engine.name()+': 40px icons after switches, four-logo folder, unknown/failure fallback, desktop/mobile, row editing');
 }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}
}

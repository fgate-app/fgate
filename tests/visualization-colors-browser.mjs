import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const lightAccents={blue:'#2563eb',emerald:'#10b981',amber:'#f59e0b',red:'#ef4444',violet:'#8b5cf6',cyan:'#06b6d4',rose:'#f43f5e',orange:'#f97316',indigo:'#6366f1',teal:'#14b8a6',lime:'#84cc16',fuchsia:'#d946ef',sky:'#0ea5e9',pink:'#ec4899',purple:'#a855f7',yellow:'#eab308',green:'#22c55e',crimson:'#e11d48',cobalt:'#1d4ed8',graphite:'#64748b'};
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const supplied=process.env.FREEDOMGATE_STORYBOOK_URL;
const server=supplied?null:spawn('python3',['-u','-m','http.server','18896','--bind','127.0.0.1','--directory','storybook-static'],{stdio:['ignore','pipe','pipe']});
const base=supplied || 'http://127.0.0.1:18896';
let browser;
function luminance(color){const channels=color.match(/[\d.]+/g).slice(0,3).map(Number).map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;}
function contrast(a,b){a=luminance(a);b=luminance(b);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}
try{
 if(server)await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',()=>reject(Error('Static Storybook server failed')));});
 browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 for(const theme of ['light','dark']){
  await page.goto(`${base}/iframe.html?id=foundations-visualization-colors--${theme}-theme&viewMode=story&globals=locale:ru`,{waitUntil:'networkidle'});
  await page.locator(`[data-chart-theme="${theme}"] .viz-shade code`).first().getByText(/^#/).waitFor();
  assert.equal(await page.locator('[data-color-family]').count(),20);
  const colors=await page.locator('.viz-swatch').evaluateAll(elements=>elements.map(element=>({token:element.dataset.colorToken,color:getComputedStyle(element).backgroundColor,opacity:getComputedStyle(element).opacity,background:getComputedStyle(element.closest('.viz-surface')).backgroundColor})));
  assert.equal(colors.length,80);
  for(const swatch of colors){
   assert.equal(swatch.opacity,'1');const channels=swatch.color.match(/[\d.]+/g).map(Number),key=swatch.token.replace('--chart-','').replace(/-fill-(low|medium|high)$/,'');
   if(swatch.token.includes('-fill-')){
    const level=swatch.token.split('-').at(-1),alphas=theme==='light'?{low:38,medium:191,high:217}:{low:64,medium:191,high:230};assert.ok(Math.abs(channels[3]-alphas[level]/255)<.01,'Fill alpha matches its level and theme');
    const accent=colors.find(color=>color.token==='--chart-'+key).color.match(/[\d.]+/g).slice(0,3).map(Number);assert.deepEqual(channels.slice(0,3),accent,'Fill hue matches accent');
   }else{
    assert.ok(!swatch.color.includes('rgba'),'Accents are opaque');
    if(theme==='light')assert.deepEqual(channels.slice(0,3),rgb(lightAccents[key]),'Supplied light HEX: '+key);
    else {assert.ok(contrast(swatch.color,swatch.background)>=3,`${key} is visible on dark cards`);assert.ok(luminance(swatch.color)>luminance('rgb('+rgb(lightAccents[key]).join(',')+')'),'Dark accent is lightened: '+key);}
   }
  }
  assert.equal(colors.find(color=>color.token==='--chart-blue').color,theme==='light'?'rgb(37, 99, 235)':'rgb(96, 165, 250)','Existing blue accent is preserved');
  const ping=await page.locator('.proxy-latency svg').evaluateAll(elements=>elements.map(element=>getComputedStyle(element).fill));
  assert.equal(await page.locator('[data-latency-chart=http] rect[data-sample=true]').count(),24,'real ping component displays the synthetic history');
  assert.equal(await page.locator('[data-latency-chart=udp] rect[data-sample=true]').count(),1);
  assert.equal(ping.length,2);assert.equal(ping[0],colors.find(color=>color.token==='--chart-teal').color);assert.equal(ping[1],colors.find(color=>color.token==='--chart-violet').color);
  await page.screenshot({path:`/tmp/fg-visualization-colors-${theme}.png`,fullPage:true});
  await page.setViewportSize({width:320,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'chart examples fit narrow screens');
  await page.setViewportSize({width:1440,height:1100});
 }
 await page.goto(`${base}/iframe.html?id=foundations-visualization-colors--compare-themes&viewMode=story&globals=locale:ru`,{waitUntil:'networkidle'});
 await page.locator('[data-chart-theme=dark] .viz-shade code').first().getByText(/^#/).waitFor();
 assert.equal(await page.locator('.viz-swatch').count(),160);
 await page.screenshot({path:'/tmp/fg-visualization-colors-compare.png',fullPage:true});
 for(const width of [320,390]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'palette comparison has no horizontal overflow');}
 for(const [locale,name] of [['en','Royal blue'],['zh-CN','皇家蓝']]){
  await page.goto(`${base}/iframe.html?id=foundations-visualization-colors--palette&viewMode=story&globals=locale:${locale};theme:light`,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name,exact:true}).waitFor();assert.equal(await page.locator('[data-color-family]').count(),20);assert.ok(!(await page.locator('.viz-palette').textContent()).includes('chart.color.'));
 }
 for(const theme of ['light','dark']){
  await page.goto(`${base}/iframe.html?id=components-dashboard-charts-synthetic-fixtures--traffic&viewMode=story&args=compact:true&globals=locale:ru;theme:${theme}`,{waitUntil:'networkidle'});
  await page.locator('.dashboard-area').first().waitFor();const area=await page.locator('.dashboard-area').first().evaluate(el=>getComputedStyle(el).fillOpacity);assert.equal(Number(area),theme==='light'?.15:.25);
  const colors=await page.locator('.dashboard-line.series-primary').evaluate(el=>{const probe=document.createElement('span');probe.style.color=getComputedStyle(el).getPropertyValue('--color-primary');document.body.append(probe);const expected=getComputedStyle(probe).color;probe.remove();return {actual:getComputedStyle(el).stroke,expected};});assert.equal(colors.actual,colors.expected,'Main blue line still uses unchanged primary color');
 }
 assert.deepEqual(errors,[]);console.log('Visualization palette: 20 supplied/adapted accents with three alpha levels per theme, 160 swatches, fill alpha, preserved blue, dark contrast, actual ping tokens and narrow layouts passed.');
}finally{await browser?.close();server?.kill();if(server)await new Promise(resolve=>server.once('exit',resolve));}

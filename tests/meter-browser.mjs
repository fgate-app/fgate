import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
const cases=[['empty',0,100,0],['half',50,100,.5],['complete',100,100,1],['traffic',512,2048,.25],['overflow',100,100,1],['negative',0,100,0],['invalid-maximum',0,1,0]];
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  for(const theme of ['light','dark']){
   const page=await browser.newPage({viewport:{width:390,height:300},reducedMotion:'reduce'}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   for(const [story,value,max,ratio] of cases){
    await page.goto(`${base}/iframe.html?id=components-meter--${story}&viewMode=story&globals=theme:${theme}`);
    const meter=page.getByRole('meter',{name:'Gateway traffic'}),fill=meter.locator('.app-meter-value');
    await expect(meter).toHaveAttribute('aria-valuenow',String(value));await expect(meter).toHaveAttribute('aria-valuemax',String(max));await expect(meter).toHaveAttribute('aria-valuemin','0');
    if(story==='traffic')await expect(meter).toHaveAttribute('aria-valuetext','512 MB');
    const trackBounds=await meter.boundingBox(),fillBounds=await fill.boundingBox();assert.equal(trackBounds.height,8);assert.equal(await meter.evaluate(e=>getComputedStyle(e).overflow),'hidden');assert.ok(Math.abs(fillBounds.width/trackBounds.width-ratio)<.005);
    assert.ok(parseFloat(await meter.evaluate(e=>getComputedStyle(e).borderRadius))>0);assert.equal(await fill.evaluate(e=>getComputedStyle(e).borderRadius),'0px');
    assert.equal(await fill.evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(story==='half')await page.screenshot({path:`/tmp/fg-meter-${engine.name()}-${theme}.png`});
   }
   assert.deepEqual(errors,[]);await page.close();console.log(`${engine.name()} ${theme}: meter ARIA, clipping, square fill, limits, ratios and reduced motion passed`);
  }
 }finally{await browser.close();}
}

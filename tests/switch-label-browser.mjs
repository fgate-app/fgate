import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:6006/iframe.html?id=components-field-help--switch-labels&viewMode=story');
  await page.getByRole('switch',{name:'Разрешить резервный шлюз',exact:true}).waitFor();
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   for(const row of await page.locator('.app-switch:has(>.field-label)').all()){
    const [track,label]=await Promise.all([row.locator('.switch-track').boundingBox(),row.locator('.field-label').boundingBox()]);
    assert.ok(Math.abs((track.y+track.height/2)-(label.y+label.height/2))<1,'label and switch share a vertical center');
   }
   await expect(page.getByRole('switch',{name:'Hidden switch',exact:true})).toHaveCount(1);
   await expect(page.locator('.app-switch').last().locator('.field-label')).toHaveCount(0);
   const first=page.getByRole('switch',{name:'Разрешить резервный шлюз',exact:true});
   const before=await first.isChecked();await page.locator('.field-label').first().click();await expect(first).toHaveJSProperty('checked',!before);
   const help=page.locator('.field-help-trigger');await help.click();await expect(page.getByRole('tooltip')).toBeVisible();await page.keyboard.press('Escape');
   await page.screenshot({path:'/private/tmp/fg-switch-label-'+engine.name()+'-'+theme+'.png',animations:'disabled'});
  }
  assert.deepEqual(errors,[]);console.log(engine.name()+': short, wrapped, small, disabled and hidden switch labels align in both themes; label click and help work');
 }finally{await browser.close();}
}

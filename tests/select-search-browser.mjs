import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const story of ['default','empty','nine-options']){
   await page.goto(base+'/iframe.html?id=components-select--'+story+'&viewMode=story');
   const input=page.getByRole('combobox');await expect(input).toHaveAttribute('readonly','');
   await page.evaluate(()=>{const field=document.createElement('input');field.id='previous-text-field';document.body.append(field);field.focus();});
   await input.tap();await expect(page.locator('.popup-list')).toBeVisible();
   assert.equal(await page.locator('#previous-text-field').evaluate(e=>document.activeElement===e),false,'previous text field releases focus');
   assert.equal(await input.evaluate(e=>document.activeElement===e),false,'tap does not focus a short static search input');
   if(story!=='empty'){await expect(input).not.toHaveValue('');await page.getByRole('option').last().tap();await expect(page.locator('.popup-list')).toHaveCount(0);assert.equal(await input.evaluate(e=>document.activeElement===e),false);}
   await input.focus();await input.press('ArrowDown');await expect(page.locator('.popup-list')).toBeVisible();await input.press('Escape');await expect(page.locator('.popup-list')).toHaveCount(0);
  }
  for(const story of ['ten-options','dynamic-search','long-list']){
   await page.goto(base+'/iframe.html?id=components-select--'+story+'&viewMode=story');
   const input=page.getByRole('combobox');await expect(input).toHaveAttribute('readonly','');await input.tap();assert.equal(await input.evaluate(e=>document.activeElement===e),false);await input.tap();await expect(input).not.toHaveAttribute('readonly');await expect(input).toBeFocused();
   await input.fill(story==='dynamic-search'?'One':'1');await expect(page.getByRole('option').first()).toBeVisible();
   await input.press('Escape');await expect(page.locator('.popup-list')).toHaveCount(0);
  }
  assert.deepEqual(errors,[]);console.log(engine.name()+': 0/5/9 static options do not focus search; 10/100 and dynamic search activate explicitly; touch and keyboard passed');
 }finally{await browser.close();}
}

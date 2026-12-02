import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});page.setDefaultTimeout(10000);
  for(const story of ['default','nine-options','ten-options','long-list']){
   await page.goto('http://127.0.0.1:6006/iframe.html?id=components-select--'+story+'&viewMode=story');const input=page.getByRole('combobox');await input.waitFor();await input.tap();await expect(page.locator('.popup-list')).toBeVisible();
   const option=page.getByRole('option').nth(2),expected=await option.textContent();await option.tap();await expect(input).toHaveValue(expected.trim());await expect(input).toHaveAttribute('aria-expanded','false');
   await page.waitForTimeout(250);assert.equal(await input.inputValue(),expected.trim(),engine.name()+': touch selection persisted');
  }
  console.log(engine.name()+': real touch changes and retains selected values in short and searchable lists');
 }finally{await browser.close();}
}

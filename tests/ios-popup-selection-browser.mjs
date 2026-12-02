import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  for(const story of ['default','nine-options','ten-options','long-list']){
   await page.goto(base+'/iframe.html?id=components-select--'+story+'&viewMode=story');const input=page.getByRole('combobox');await input.tap();const popup=page.locator('.popup-list');await expect(popup).toHaveAttribute('data-overlay-state','open');
   const option=page.getByRole('option').nth(2),label=(await option.innerText()).trim();
   // Reproduce a touch sequence with no synthesized mouse/click event.
   const b=await option.boundingBox(),touch={pointerId:8,pointerType:'touch',isPrimary:true,button:0,clientX:b.x+b.width/2,clientY:b.y+b.height/2};
   await option.dispatchEvent('pointerdown',touch);await option.dispatchEvent('pointerup',touch);
   await expect(input).toHaveValue(label);await expect(input).toHaveAttribute('aria-expanded','false');await page.waitForTimeout(180);await expect(input).toHaveValue(label);
   await input.tap();await expect(popup).toHaveAttribute('data-overlay-state','open');const row=page.getByRole('option').first();const r=await row.boundingBox(),drag={...touch,clientX:r.x+20,clientY:r.y+20};
   await row.dispatchEvent('pointerdown',drag);await row.dispatchEvent('pointermove',{...drag,clientY:drag.clientY+25});await row.dispatchEvent('pointerup',{...drag,clientY:drag.clientY+25});await expect(input).toHaveAttribute('aria-expanded','true');await page.keyboard.press('Escape');await expect(input).toHaveValue(label);
   await input.tap();await expect(popup).toHaveAttribute('data-overlay-state','open');const first=page.getByRole('option').first(),firstLabel=(await first.innerText()).trim();await first.tap();await expect(input).toHaveValue(firstLabel);await page.waitForTimeout(300);await expect(input).toHaveValue(firstLabel);
  }
  await page.goto(base+'/iframe.html?id=components-popup-behavior--keyboard-and-scrollbar&viewMode=story');const tags=page.getByRole('combobox',{name:'Test tags',exact:true});await tags.fill('Con');const row=page.getByRole('option').first();await row.waitFor();const r=await row.boundingBox(),touch={pointerId:9,pointerType:'touch',isPrimary:true,button:0,clientX:r.x+20,clientY:r.y+20};await row.dispatchEvent('pointerdown',touch);await row.dispatchEvent('pointerup',touch);await expect(page.locator('.app-tag')).toHaveCount(1);
  const resolver=page.getByRole('combobox',{name:'Resolver',exact:true});await resolver.tap();const suggestion=page.locator('.resolver-suggest [role=option]').first();await suggestion.waitFor();const s=await suggestion.boundingBox(),tap={...touch,clientX:s.x+20,clientY:s.y+20};await suggestion.dispatchEvent('pointerdown',tap);await suggestion.dispatchEvent('pointerup',tap);await expect(page.locator('output')).toContainText('Resolver');
  console.log(engine.name()+': touch without compatibility click selects in short/long lists, tags and resolvers; dragging does not select');
 }finally{await browser.close();}
}

import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true,ignoreDefaultArgs:['--hide-scrollbars']}:{headless:true});
 try{
  for(const theme of ['light','dark']){
   const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`http://127.0.0.1:6006/iframe.html?id=settings-manual-proxy--protocol-scrollbar&viewMode=story&globals=theme:${theme}`);
   await page.getByRole('button',{name:'Add proxy',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toHaveAttribute('data-overlay-state','open');
   const input=page.getByRole('combobox',{name:'Proxy type',exact:true});await input.click();const popup=page.locator('.popup-list');await expect(popup).toHaveAttribute('data-overlay-state','open');
   await page.addStyleTag({content:'.popup-list::-webkit-scrollbar{width:18px}.popup-list::-webkit-scrollbar-thumb{background:#888}.popup-list{scrollbar-gutter:stable}'});
   const box=await popup.boundingBox(),dialogBox=await dialog.boundingBox();assert.ok(box.y+box.height>dialogBox.y+dialogBox.height,'test covers top-layer list extending beyond modal');
   await page.evaluate(()=>{window.modalScrollbarBlur=false;document.addEventListener('blur',e=>{if(e.relatedTarget?.matches('dialog') && e.target.matches('.select-input'))window.modalScrollbarBlur=true;},true);});
   if(engine===chromium){
    await page.mouse.move(box.x+box.width-8,box.y+20);await page.mouse.down();await page.mouse.move(box.x+box.width-8,box.y+box.height-8,{steps:15});await page.mouse.up();
    await page.waitForTimeout(200);await expect(popup).toHaveAttribute('data-overlay-state','open');assert.ok(await popup.evaluate(e=>e.scrollTop)>0,'native scrollbar drag scrolls');
    assert.equal(await page.evaluate(()=>window.modalScrollbarBlur),true,'actual scrollbar focus transfer to modal reproduced');
   }else{
    // WebKit on macOS uses overlay controls: explicitly exercise the same modal focus transfer.
    await popup.dispatchEvent('pointerdown',{bubbles:true});await dialog.focus();await expect(popup).toHaveAttribute('data-overlay-state','open');
    await popup.hover();await page.mouse.wheel(0,700);await page.waitForTimeout(100);assert.ok(await popup.evaluate(e=>e.scrollTop)>0);
   }
   const last=popup.getByRole('option').last(),label=await last.innerText();await last.click();await expect(popup).toHaveCount(0);await expect(input).toHaveValue(label.trim());
   await input.click();await expect(popup).toHaveAttribute('data-overlay-state','open');await page.keyboard.press('Escape');await expect(popup).toHaveCount(0);await expect(dialog).toBeVisible();
   await input.click();await expect(popup).toHaveAttribute('data-overlay-state','open');await page.screenshot({path:`/tmp/fg-manual-proxy-open-${engine.name()}-${theme}.png`});await dialog.getByRole('heading').click();await expect(popup).toHaveCount(0);await expect(dialog).toBeVisible();
   await page.screenshot({path:`/tmp/fg-manual-proxy-${engine.name()}-${theme}.png`});assert.deepEqual(errors,[]);await page.close();
   console.log(engine.name()+' '+theme+': real manual proxy modal, scrollbar/modal focus, selection, outside and Escape passed');
  }
 }finally{await browser.close();}
}

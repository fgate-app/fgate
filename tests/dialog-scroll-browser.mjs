import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  for(const theme of ['light','dark'])for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:600}:{width:1280,height:720},hasTouch:mobile,isMobile:mobile}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`${base}/iframe.html?id=foundations-overlay-motion--scrollable-content&viewMode=story&globals=theme:${theme}`);
   for(const footer of [true,false]){
    await page.getByRole('button',{name:footer?'Open with footer':'Open without footer',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Long form'}),body=dialog.locator('.app-dialog-body'),head=dialog.locator('.app-dialog-head'),actions=dialog.locator('.app-dialog-actions');
    await expect(dialog).toHaveAttribute('data-overlay-state','open');
    const headBefore=await head.boundingBox(),actionsBefore=footer?await actions.boundingBox():null;
    assert.ok(await body.evaluate(e=>e.scrollHeight>e.clientHeight));
    assert.equal(await dialog.evaluate(e=>getComputedStyle(e).overflowY),'hidden');
    assert.ok(await dialog.evaluate(e=>e.scrollHeight<=e.clientHeight+1),'dialog has no outer scroll range');
    if(mobile)await body.evaluate(e=>e.scrollBy(0,600));else{await body.hover();await page.mouse.wheel(0,600);}
    await expect.poll(()=>body.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);
    assert.equal(await dialog.evaluate(e=>e.scrollTop),0);
    assert.deepEqual(await head.boundingBox(),headBefore);
    if(footer)assert.deepEqual(await actions.boundingBox(),actionsBefore);
    await dialog.getByRole('textbox',{name:'Field 30',exact:true}).scrollIntoViewIfNeeded();
    assert.equal(await dialog.evaluate(e=>e.scrollTop),0);assert.deepEqual(await head.boundingBox(),headBefore);
    // Resizing an open long form must leave both fixed parts within its border.
    await page.setViewportSize(mobile?{width:390,height:320}:{width:1280,height:400});
    const bounds=await dialog.boundingBox(),header=await head.boundingBox(),content=await body.boundingBox();
    assert.ok(bounds.y>=0 && bounds.y+bounds.height<=(mobile?320:400));
    assert.ok(header.height>30 && content.height>0 && header.y>=bounds.y);
    if(footer){const f=await actions.boundingBox();assert.ok(f.y+f.height<=bounds.y+bounds.height+0.5);assert.ok(f.height>30);}
    await dialog.getByRole('combobox',{name:'Bottom route'}).click();
    const popup=dialog.locator('[data-popup-host] .popup-list');await expect(popup).toHaveAttribute('data-overlay-state','open');
    assert.equal(await popup.evaluate(e=>e.matches(':popover-open')),true);
    await page.getByRole('option',{name:'Second',exact:true}).click();await expect(popup).toHaveCount(0);
    await dialog.getByRole('button',{name:'Close',exact:true}).click();await expect(page.locator('dialog[open]')).toHaveCount(0);
    await page.setViewportSize(mobile?{width:390,height:600}:{width:1280,height:720});
   }
   assert.deepEqual(errors,[]);await page.close();console.log(`${engine.name()} ${theme} ${mobile?'touch':'desktop'}: body-only scroll, fixed header/footer, resize and top-layer select passed`);
  }
 }finally{await browser.close();}
}

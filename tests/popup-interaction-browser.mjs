import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const url='http://127.0.0.1:6006/iframe.html?id=components-popup-behavior--keyboard-and-scrollbar&viewMode=story';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true,ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar','--enable-blink-features=CSSScrollbars']}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);const select=page.getByRole('combobox',{name:'Test select',exact:true});await select.waitFor();
  await page.addStyleTag({content:'.popup-list::-webkit-scrollbar{width:18px}.popup-list::-webkit-scrollbar-thumb{background:#888}.popup-list{scrollbar-gutter:stable}'});
  // Simulate the independent keyboard viewport rather than resizing the layout.
  // Install synthetic metrics on the real event target: listeners stay real.
  await page.evaluate(()=>{window.setTestViewport=(values,type)=>{for(const [key,value] of Object.entries(values))Object.defineProperty(visualViewport,key,{value,configurable:true});visualViewport.dispatchEvent(new Event(type));};});
  await select.click();const popup=page.locator('.popup-list');await expect(popup).toBeVisible();await page.waitForTimeout(180);
  await page.evaluate(()=>window.setTestViewport({height:100,offsetTop:0},'resize'));await page.waitForTimeout(80);
  const covered=await popup.boundingBox();assert.ok(covered.y>=8 && covered.y+covered.height<=92.5,'keyboard-covered anchor stays within visual viewport');
  await page.evaluate(()=>window.setTestViewport({height:320,offsetTop:40},'resize'));
  await page.waitForTimeout(80);
  let geometry=await popup.evaluate(e=>({rect:e.getBoundingClientRect().toJSON(),max:parseFloat(e.style.maxHeight)}));
  assert.ok(geometry.rect.y>=48);assert.ok(geometry.rect.bottom<=352.5);
  await page.evaluate(()=>window.setTestViewport({height:430,offsetTop:100},'scroll'));await page.waitForTimeout(80);
  geometry=await popup.evaluate(e=>e.getBoundingClientRect().toJSON());assert.ok(geometry.y>=108);assert.ok(geometry.bottom<=522.5);
  await select.press('Escape');await expect(popup).toHaveCount(0);
  await page.evaluate(()=>window.setTestViewport({height:844,offsetTop:0},'resize'));
  await select.click();await page.waitForTimeout(180);
  await page.addStyleTag({content:'.popup-list::-webkit-scrollbar{width:18px}.popup-list::-webkit-scrollbar-thumb{background:#888}.popup-list{scrollbar-gutter:stable}'});
  const box=await popup.boundingBox();const x=box.x+box.width-8;
  await page.mouse.move(x,box.y+22);await page.mouse.down();await page.mouse.move(x,box.y+180,{steps:12});await page.mouse.up();
  await page.waitForTimeout(200);await expect(popup).toBeVisible();
  // WebKit/macOS uses overlay controls; Chromium forced classic scrollbar is draggable.
  if(engine===chromium)assert.ok(await popup.evaluate(e=>e.scrollTop)>0,'native scrollbar drag scrolls without closing');
  await page.keyboard.press('Escape');await expect(popup).toHaveCount(0);await select.click();await expect(popup).toBeVisible();
  await popup.hover();await page.mouse.wheel(0,900);await page.waitForTimeout(120);assert.ok(await popup.evaluate(e=>e.scrollTop)>0);
  await popup.getByRole('option').last().click();await expect(popup).toHaveCount(0);
  const input=page.getByRole('combobox',{name:'Test tags',exact:true});
  await input.fill('Con');await expect(popup).toHaveAttribute('data-overlay-state','open');
  await popup.dispatchEvent('pointerdown',{bubbles:true});await input.evaluate(e=>e.blur());await page.waitForTimeout(200);await expect(popup).toBeVisible();
  await page.evaluate(()=>window.setTestViewport({height:380,offsetTop:60},'resize'));await page.waitForTimeout(60);
  let bounds=await popup.boundingBox();assert.ok(bounds.y>=68 && bounds.y+bounds.height<=432.5);
  await page.evaluate(()=>window.setTestViewport({height:844,offsetTop:0},'resize'));
  await popup.getByRole('option').first().click();await expect(page.locator('.app-tag').first()).toBeVisible();
  const resolver=page.getByRole('combobox',{name:'Resolver',exact:true});
  await resolver.click();const suggestions=page.locator('.resolver-suggest');await expect(suggestions).toHaveAttribute('data-overlay-state','open');
  await suggestions.dispatchEvent('pointerdown',{bubbles:true});await resolver.evaluate(e=>e.blur());await page.waitForTimeout(220);await expect(suggestions).toBeVisible();
  await suggestions.getByRole('option').first().click();await expect(page.locator('output')).toContainText('Resolver');
  await resolver.click();await expect(suggestions).toBeVisible();await page.mouse.click(4,4);await expect(suggestions).toHaveCount(0);
  await page.getByRole('button',{name:'Open dialog',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByRole('combobox').click();await expect(dialog.locator('[data-popup-host] .popup-list')).toBeVisible();
  await page.keyboard.press('Escape');await expect(popup).toHaveCount(0);await expect(dialog).toBeVisible();
  await page.screenshot({path:`/tmp/fg-popup-${engine.name()}.png`});assert.deepEqual(errors,[]);
  console.log(engine.name()+': keyboard viewport, scrollbar/focus, selection and modal top layer passed');
 }finally{await browser.close();}
}

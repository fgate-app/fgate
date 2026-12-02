import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await page.goto(base+'/iframe.html?id=components-popup-behavior--mobile-focus-and-selection&viewMode=story');
  await page.getByTestId('user-menu').tap();
  assert.equal(await page.evaluate(()=>document.activeElement?.tagName==='INPUT'),false);
  const theme=page.getByTestId('theme'),language=page.getByTestId('language');
  await theme.tap();const row=page.getByRole('option').filter({hasText:/Light|Светлая/}).first();await row.waitFor();
  const b=await row.boundingBox(),tap={pointerId:7,pointerType:'touch',isPrimary:true,button:0,clientX:b.x+20,clientY:b.y+20};
  await row.dispatchEvent('pointerdown',tap);await row.dispatchEvent('pointerup',tap);
  // iOS may retarget its delayed click after the selected row has disappeared.
  // Deliver that click directly to the control behind it, not to the old row.
  await language.dispatchEvent('click',{detail:1,clientX:tap.clientX,clientY:tap.clientY});
  await expect(language).toHaveAttribute('aria-expanded','false');
  await expect(theme).toHaveAttribute('aria-expanded','false');
  await language.tap();await expect(language).toHaveAttribute('aria-expanded','true');await page.keyboard.press('Escape');
  await page.getByTestId('user-menu').tap();
  const select=page.getByRole('combobox',{name:'Connections',exact:true});
  await select.tap();await expect(select).toHaveAttribute('readonly','');
  assert.equal(await select.evaluate(e=>document.activeElement===e),false);
  await select.tap();await expect(select).not.toHaveAttribute('readonly','');await expect(select).toBeFocused();
  await select.fill('Connection 23');await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('option').tap();await expect(select).toHaveValue('Connection 23');
  assert.equal(await select.evaluate(e=>document.activeElement===e),false);
  await page.getByRole('button',{name:'Open mobile form'}).tap();await expect(page.getByRole('dialog',{name:'Mobile form'})).toBeVisible();
  const name=page.getByRole('textbox',{name:'Name',exact:true});
  assert.equal(await name.evaluate(e=>document.activeElement===e),false);
  await name.tap();await expect(name).toBeFocused();await name.fill('Explicit input');
  await page.screenshot({path:'/tmp/fg-mobile-focus-'+engine.name()+'.png'});
  console.log(engine.name()+': retargeted click blocked; next touch works; mobile list/form do not autofocus; explicit search filters and selects');
 }finally{await browser.close();}
}

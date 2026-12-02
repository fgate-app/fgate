import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
const artifacts=process.env.FG_COMPONENT_ARTIFACTS || '/tmp/fg-form-components';
mkdirSync(artifacts,{recursive:true});
const results=[];
const story=(id,theme,size='m')=>`${base}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}&args=size:${size}`;
try{
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
  try{
   for(const theme of ['light','dark'])for(const mobile of [false,true])for(const size of ['s','m']){
    const name=`${engine.name()}-${theme}-${mobile?'touch':'desktop'}-${size}`;
    if(process.env.FG_COMPONENT_CASE && !name.includes(process.env.FG_COMPONENT_CASE))continue;
    const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:900},hasTouch:mobile,isMobile:mobile});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const activate=locator=>mobile?locator.tap():locator.click();
    const model=()=>page.getByTestId('model').evaluate(e=>JSON.parse(e.textContent));
    const state=async(key,value)=>expect.poll(async()=>(await model())[key]).toEqual(value);
    try{
     await page.goto(story('components-form-contracts--interactive',theme,size));
     const text=page.getByRole('textbox',{name:'Text',exact:true}),notes=page.getByRole('textbox',{name:'Notes',exact:true});
     await text.fill('Привет 👋');await state('text','Привет 👋');
     await text.fill('');await text.pressSequentially('123456789012345678901234');await state('text','12345678901234567890');
     await notes.fill('Line one\nСтрока два');await state('multiline','Line one\nСтрока два');
     const readonly=page.getByRole('textbox',{name:'Read only',exact:true});await readonly.focus();await readonly.press('ArrowLeft');await readonly.press('x');await expect(readonly).toHaveValue('Fixed');
     for(const field of [text,notes])assert.equal(await field.evaluate(e=>getComputedStyle(e).fontSize),'13px');
     await activate(page.getByRole('button',{name:'Field action',exact:true}));await state('actions',1);await state('submits',0);
     await activate(page.getByTestId('action-button'));await state('clicks',1);await state('submits',0);
     await page.getByTestId('action-button').focus();await page.keyboard.press('Enter');await page.keyboard.press('Space');await state('clicks',3);
     await activate(page.getByTestId('submit-button'));await state('submits',1);
     const icon=page.getByRole('button',{name:'Icon action',exact:true}),box=await icon.boundingBox();assert.equal(box.width,box.height);assert.equal(box.width,size==='s'?24:44);
     await activate(icon);await state('actions',2);await state('submits',1);

     const select=page.getByRole('combobox',{name:'Route',exact:true});await activate(select);
     if(mobile)assert.equal(await select.evaluate(e=>document.activeElement===e),false);
     const unavailable=page.getByRole('option',{name:'Unavailable',exact:true});await expect(unavailable).toHaveAttribute('aria-disabled','true');await unavailable.click({force:true});await state('selected','one');await expect(select).toHaveAttribute('aria-expanded','true');
     await activate(page.getByRole('option',{name:'Second',exact:true}));await state('selected','two');await expect(select).toHaveValue('Second');
     await select.focus();await select.press('ArrowDown');await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await state('selected','two');
     await activate(select);await page.keyboard.press('Home');await page.keyboard.press('Escape');await expect(select).toHaveValue('Second');
     await activate(select);await page.keyboard.press('Tab');await expect(select).toHaveAttribute('aria-expanded','false');

     const tags=page.getByRole('textbox',{name:'Tags',exact:true}),tagRoot=page.locator('.app-tag-input').filter({has:tags});
     await tags.fill('alpha');await tags.press('Enter');await state('tags',['alpha']);
     await tags.fill('alpha');await tags.press('Enter');await state('tags',['alpha']);
     await tags.evaluate(e=>{const data=new DataTransfer();data.setData('text/plain','beta,\ngamma,alpha');e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});await state('tags',['alpha','beta','gamma']);
     await tags.fill('draft');await tags.press('Backspace');await state('tags',['alpha','beta','gamma']);
     await tags.fill('');await tags.press('Backspace');await state('tags',['alpha','beta']);
     await activate(tagRoot.getByRole('button',{name:'alpha',exact:true}));await state('tags',['beta']);
     await tags.fill('delta');await activate(notes);await state('tags',['beta','delta']);
     const members=page.getByRole('combobox',{name:'Members',exact:true});
     for(const label of ['Alpha','Beta']){await activate(members);await activate(page.getByRole('option',{name:label,exact:true}));}
     await state('members',['a','b']);await expect(members).toBeDisabled();
     const memberRoot=page.locator('.app-tag-input').filter({has:members});
     await activate(memberRoot.getByRole('button',{name:'Alpha',exact:true}));await expect(members).toBeEnabled();await state('members',['b']);
     await activate(members);await expect(page.getByRole('option',{name:'Beta',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
     for(const root of [tagRoot,memberRoot])assert.equal(Math.round((await root.boundingBox()).height),size==='s'?32:44);

     await activate(page.getByTestId('toggle-disabled'));
     for(const field of [text,notes,select,tags,members])await expect(field).toBeDisabled();
     for(const button of [page.getByTestId('action-button'),page.getByTestId('submit-button'),icon,tagRoot.getByRole('button',{name:'beta',exact:true})])await expect(button).toBeDisabled();
     const before=await model();await page.getByTestId('action-button').click({force:true});await icon.click({force:true});await tagRoot.getByRole('button',{name:'beta',exact:true}).click({force:true});await select.click({force:true});assert.deepEqual(await model(),before);await expect(page.locator('.popup-list')).toHaveCount(0);
     await activate(page.getByTestId('toggle-disabled'));await text.fill('Enabled again');await state('text','Enabled again');

     await activate(page.getByRole('button',{name:'Open profile host',exact:true}));
     const host=page.getByRole('dialog',{name:'Profile host',exact:true});await expect(host).toHaveAttribute('data-overlay-state','open');
     await activate(host.getByTestId('user-menu'));await expect(page.locator('.user-popup')).toBeVisible();
     await page.keyboard.press('Escape');await expect(page.locator('.user-popup')).toHaveCount(0);await expect(host).toBeVisible();
     await page.keyboard.press('Escape');await expect(page.locator('dialog[open]')).toHaveCount(0);

     await page.goto(story('foundations-overlay-motion--unsaved-changes',theme));
     await page.evaluate(()=>{window.backdropEvents=[];for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,e=>{window.backdropEvents.push({type,pointerId:e.pointerId,pointerType:e.pointerType,target:e.target.tagName,x:e.clientX,y:e.clientY});window.backdropEvents=window.backdropEvents.slice(-15);},true);});
     const dialog=page.getByRole('dialog',{name:'Editable form',exact:true}),confirm=page.getByRole('dialog',{name:'Exit without saving',exact:true});
     const show=async()=>{await activate(page.getByRole('button',{name:'Edit form',exact:true}));await expect(dialog).toHaveAttribute('data-overlay-state','open');};
     const outside=()=>mobile?page.touchscreen.tap(4,4):page.mouse.click(4,4);
     await show();const nameField=dialog.getByRole('textbox',{name:'Name',exact:true});
     if(mobile)assert.equal(await nameField.evaluate(e=>document.activeElement===e),false);else await expect(nameField).toBeFocused();
     await page.getByRole('button',{name:'Edit form',exact:true}).evaluate(e=>e.focus());assert.equal(await page.evaluate(()=>!!document.activeElement?.closest('dialog[open]')),true,'modal blocks background focus');
     const drag={button:0,isPrimary:true,pointerType:'touch',pointerId:41,clientX:4,clientY:4};
     await dialog.dispatchEvent('pointerdown',drag);await dialog.dispatchEvent('pointerup',{...drag,clientX:40});await dialog.dispatchEvent('click',{...drag,pointerType:'mouse',pointerId:42,detail:1,clientX:40});await expect(dialog).toBeVisible();
     await dialog.dispatchEvent('pointerdown',drag);await dialog.dispatchEvent('pointercancel',drag);await dialog.dispatchEvent('click',{...drag,pointerType:'mouse',pointerId:42,detail:1});await expect(dialog).toBeVisible();
     await outside();await expect(dialog).toBeHidden();await expect(page.locator('dialog[open]')).toHaveCount(0);await expect(confirm).toHaveCount(0);
     await show();await nameField.fill('Changed');await outside();await expect(confirm).toBeVisible();await expect(dialog).toBeVisible();
     await activate(confirm.getByRole('button',{name:'Stay',exact:true}));await expect(confirm).toBeHidden();await expect(page.locator('dialog[open]')).toHaveCount(1);await expect(nameField).toHaveValue('Changed');
     await nameField.fill('Original');await outside();await expect(dialog).toBeHidden();await expect(page.locator('dialog[open]')).toHaveCount(0);
     await show();await nameField.fill('Discard me');await outside();await expect(confirm).toBeVisible();await activate(confirm.locator('.app-dialog-actions').getByRole('button',{name:'Exit',exact:true}));await expect(dialog).toBeHidden();await expect(page.locator('dialog[open]')).toHaveCount(0);await expect(confirm).toBeHidden();
     await show();await expect(nameField).toHaveValue('Original');
     const route=dialog.getByRole('combobox',{name:'Form route',exact:true});await activate(route);await expect(dialog.locator('[data-popup-host] .popup-list')).toBeVisible();
     await page.keyboard.press('Escape');await expect(page.locator('.popup-list')).toHaveCount(0);await expect(dialog).toBeVisible();
     await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(page.locator('dialog[open]')).toHaveCount(0);
     await show();await nameField.fill('Saved');await activate(dialog.getByRole('button',{name:'Save',exact:true}));await expect(dialog).toBeHidden();await expect(page.locator('dialog[open]')).toHaveCount(0);await expect(confirm).toHaveCount(0);
     assert.deepEqual(errors,[]);results.push({name,passed:true});console.log(name+': inputs, buttons, selects, tag inputs, dialogs passed');
    }catch(error){
     await page.screenshot({path:`${artifacts}/${name}.png`,fullPage:true}).catch(()=>{});
     writeFileSync(`${artifacts}/${name}.html`,await page.content().catch(()=>''));
     const events=await page.evaluate(()=>window.backdropEvents).catch(()=>undefined);results.push({name,passed:false,error:error.message,consoleErrors:errors,events});throw error;
    }finally{await page.close();}
   }
  }finally{await browser.close();}
 }
}finally{writeFileSync(`${artifacts}/report.json`,JSON.stringify({generatedAt:new Date().toISOString(),results},null,2)+'\n');}

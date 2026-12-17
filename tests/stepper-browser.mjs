import {storybookServer} from './fixtures/storybook-server.mjs';
import {chromium,webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const {base,close}=await storybookServer();
const folder='/private/tmp/fg-stepper-final';mkdirSync(folder,{recursive:true});
try{
for(const [name,engine] of Object.entries({chromium,webkit})){
 const browser=await engine.launch(name==='chromium'?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const orientation of ['horizontal','vertical'])for(const width of [1280,390])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:900});await page.goto(`${base}/iframe.html?id=components-stepper--${orientation==='vertical'?'vertical':'in-progress'}&viewMode=story&globals=theme:${theme};locale:ru`);
   const root=page.locator('.app-stepper');await root.waitFor();if(orientation==='vertical' && width===390)await root.evaluate(el=>{el.style.width='160px';});
   if(orientation==='vertical')await expect(root.locator('.stepper-title').first()).toBeVisible();
   const geometry=await root.evaluate(el=>{
    const markers=[...el.querySelectorAll('.stepper-marker')],result=[];
    for(const marker of markers){const r=marker.getBoundingClientRect(),n=marker.querySelector('span,svg'),p=n.getBoundingClientRect();result.push(Math.abs(r.x+r.width/2-p.x-p.width/2)<1 && Math.abs(r.y+r.height/2-p.y-p.height/2)<1 && p.width>0 && p.height>0 && getComputedStyle(marker).borderTopWidth==='2px');}
    const items=[...el.querySelectorAll('.stepper-item')];
    const vertical=el.classList.contains('is-vertical');
    const connected=items.slice(0,-1).every((item,i)=>{
     const a=item.getBoundingClientRect(),marker=item.querySelector('.stepper-marker').getBoundingClientRect(),next=items[i+1].querySelector('.stepper-marker').getBoundingClientRect(),css=getComputedStyle(item,'::after');
     if(vertical)return Math.abs(a.left+parseFloat(css.insetInlineStart)+parseFloat(css.width)/2-marker.left-marker.width/2)<1 && Math.abs(a.top+parseFloat(css.top)-marker.top-marker.height/2)<1 && Math.abs(parseFloat(css.height)-(next.top+next.height/2-marker.top-marker.height/2))<1;
     return Math.abs(parseFloat(css.insetInlineStart)-a.width/2)<1 && Math.abs(parseFloat(css.width)-(next.left+next.width/2-marker.left-marker.width/2))<1;
    });
    return {centered:result.every(Boolean),connected,fits:el.scrollWidth<=el.clientWidth+1,completedBorder:items.filter(item=>item.classList.contains('stepper-complete')).every(item=>getComputedStyle(item.querySelector('.stepper-marker')).borderTopColor===getComputedStyle(item,'::after').backgroundColor)};
   });assert.deepEqual(geometry,{centered:true,connected:true,fits:true,completedBorder:true},`${name}/${orientation}/${width}/${theme}`);
   await root.getByRole('button',{name:'Домашняя сеть · Пройден',exact:true}).click();await expect(root.locator('[aria-current="step"]')).toHaveAccessibleName('Домашняя сеть · Текущий шаг');
   await page.screenshot({animations:'disabled',path:`${folder}/${name}-${orientation}-${width}-${theme}.png`});
  }
  assert.deepEqual(errors,[]);console.log(`${name}: horizontal/vertical marker centres, continuous connectors, previous-step navigation, both themes and mobile passed.`);
 }finally{await browser.close();}
}

}finally{await close();}

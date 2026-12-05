import {chromium,webkit} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6010';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
 const browser=await engine.launch(name==='chromium'?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const visit=async (story,theme='dark')=>{await page.goto(`${base}/iframe.html?id=components-definition-list--${story}&viewMode=story&globals=theme:${theme};locale:en`);await page.locator('.app-definition-list').waitFor();};
  for(const theme of ['dark','light']){
   await visit('default',theme);
   const rows=await page.locator('.definition-row').evaluateAll(elements=>elements.map(el=>{
    const dt=el.querySelector('dt'),dd=el.querySelector('dd');return {term:dt.getBoundingClientRect().toJSON(),value:dd.getBoundingClientRect().toJSON(),font:getComputedStyle(dd).fontSize,dots:getComputedStyle(dt,'::after').backgroundImage};
   }));
   assert.equal(rows.length,3);assert.ok(rows.every(row=>row.font==='13px' && row.dots.includes('repeating-linear-gradient') && row.dots.includes('1px') && row.dots.includes('3px')));
   assert.ok(rows.every(row=>Math.abs(row.value.x-rows[0].value.x)<1),'aligned value column');
   assert.ok(rows.every(row=>Math.abs(row.term.width*2-row.value.width)<1),'value column is twice as wide as key with dots');
   assert.ok(rows.every(row=>row.value.x>row.term.x && Math.abs(row.value.y-row.term.y)<1),'horizontal rows');
   assert.equal(await page.locator('dd').last().innerText(),'—');
   await page.screenshot({path:`/tmp/fg-definition-${name}-${theme}.png`});
  }
  await visit('long-content');
  assert.equal(await page.locator('dd').nth(2).innerText(),'0');assert.equal(await page.locator('dd').nth(3).innerText(),'false');
  for(const width of [1280,390]){
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal overflow');
   for(const value of await page.locator('dd').evaluateAll(els=>els.map(el=>({width:el.clientWidth,scroll:el.scrollWidth}))))assert.ok(value.scroll<=value.width+1,'unbroken URL wraps');
  }
  await page.setViewportSize({width:1280,height:900});
  for(const story of ['narrow-container','vertical']){
   await visit(story);
   const layout=await page.locator('.definition-row').first().evaluate(el=>({term:el.querySelector('dt').getBoundingClientRect().toJSON(),value:el.querySelector('dd').getBoundingClientRect().toJSON(),dots:getComputedStyle(el.querySelector('dt'),'::after').display}));
   assert.ok(layout.value.y>=layout.term.bottom);assert.equal(layout.dots,'none');
  }
  await visit('custom-value');assert.equal(await page.getByRole('link',{name:'example.com'}).getAttribute('href'),'https://example.com');
  await visit('diagnostic-source');assert.equal(await page.locator('dt').first().innerText(),'Источник');assert.equal(await page.locator('dd').first().innerText(),'Example list · 1234567');
  await page.goto(`${base}/iframe.html?id=diagnostics-check-texts--blocklist&viewMode=story&globals=locale:ru`);await page.locator('.diagnostic-finding[open] .app-definition-list').first().waitFor();
  assert.equal(await page.locator('.diagnostic-finding .definition-row').filter({has:page.locator('dt',{hasText:'Список загружен'})}).first().locator('dd').innerText(),'05.12.2026');
  await page.screenshot({path:`/tmp/fg-definition-blocklist-${name}.png`});
  await page.goto(`${base}/iframe.html?id=components-gateway-diagnostics-dialog--all-checks-enabled&viewMode=story&globals=locale:ru`);await page.getByTestId('diagnostic-summary').waitFor();await page.locator('dialog[open][data-overlay-state="open"]').waitFor();
  assert.equal(await page.getByTestId('diagnostic-identity').locator('.app-definition-list').count(),1);
  const cards=await page.locator('dialog[open] .diagnostic-findings').evaluateAll(groups=>groups.map(group=>({frame:getComputedStyle(group).borderTopWidth,radius:getComputedStyle(group).borderTopLeftRadius,items:[...group.children].map(el=>({top:getComputedStyle(el).borderTopWidth,bottom:getComputedStyle(el).borderBottomWidth,topRadius:getComputedStyle(el).borderTopLeftRadius,bottomRadius:getComputedStyle(el).borderBottomLeftRadius}))})));
  assert.ok(cards.length>=4 && cards.every(card=>card.frame==='1px' && card.radius==='16px'),'one rounded frame per check group');
  for(const card of cards){
   assert.ok(card.items.every((item,index)=>item.top===(index===0?'0px':'1px') && item.bottom==='0px'),'only one horizontal separator between details');
   assert.equal(card.items[0].topRadius,'16px');assert.equal(card.items.at(-1).bottomRadius,'16px');
   assert.ok(card.items.slice(1).every(item=>item.topRadius==='0px'));
   assert.ok(card.items.slice(0,-1).every(item=>item.bottomRadius==='0px'));
  }
  const firstSummary=page.locator('.diagnostic-finding summary').first();
  await firstSummary.focus();await firstSummary.press('Enter');
  assert.equal(await firstSummary.locator('..').getAttribute('open'),'');
  await firstSummary.press('Enter');assert.equal(await firstSummary.locator('..').getAttribute('open'),null);

  const headingSizes=await page.locator('dialog[open]').evaluate(el=>({title:parseFloat(getComputedStyle(el.querySelector('.app-dialog-head h2')).fontSize),sections:[...el.querySelectorAll('h4')].map(h=>parseFloat(getComputedStyle(h).fontSize))}));
  assert.ok(await page.locator('dialog[open] h4').evaluateAll(elements=>elements.every(el=>getComputedStyle(el).paddingBlockStart==='12px')),'extra 12px above each subheading');
  assert.equal(headingSizes.title,18);assert.ok(headingSizes.sections.length>3 && headingSizes.sections.every(size=>size===16),'all diagnostic subheadings are 16px, below the 18px title');
  const targetStatus=page.getByTestId('diagnostic-target-status');
  assert.deepEqual(await targetStatus.locator('dt').allTextContents(),['Проверены не полностью','Не открылись']);
  assert.deepEqual(await targetStatus.locator('dd').allTextContents(),['example.net','example.org']);
  const identity=page.getByTestId('diagnostic-identity');
  const desktop=await identity.evaluate(el=>({container:el.clientWidth,gap:parseFloat(getComputedStyle(el.querySelector('.app-definition-list')).columnGap),key:el.querySelector('dt').getBoundingClientRect().width,value:el.querySelector('dd').getBoundingClientRect().width}));
  assert.ok(Math.abs(desktop.key-(desktop.container/2-desktop.gap)/2)<1,'identity preserves key width from the original half-width 1:1 block');
  assert.ok(Math.abs(desktop.value-desktop.key*2)<1,'identity value grows without taking key space');
  await page.locator('.diagnostic-finding summary').first().click();
  const detail=page.locator('.diagnostic-finding[open] .diagnostic-detail').first();
  const desktopDetail=await detail.evaluate(el=>({container:el.clientWidth-parseFloat(getComputedStyle(el).paddingLeft),gap:parseFloat(getComputedStyle(el.querySelector('.app-definition-list')).columnGap),key:el.querySelector('dt').getBoundingClientRect().width,value:el.querySelector('dd').getBoundingClientRect().width}));
  assert.ok(Math.abs(desktopDetail.key-(desktopDetail.container/2-desktopDetail.gap)/2)<1,'detail preserves its original key width');
  assert.ok(Math.abs(desktopDetail.value-desktopDetail.key*2)<1,'detail value grows without taking key space');
  const desktopAlignment=await page.locator('.diagnostic-finding[open]').first().evaluate(el=>({title:el.querySelector('.diagnostic-finding-title').getBoundingClientRect().x,description:el.querySelector('.diagnostic-detail>p').getBoundingClientRect().x,properties:el.querySelector('.diagnostic-properties').getBoundingClientRect().x}));
  assert.ok(Math.abs(desktopAlignment.title-desktopAlignment.description)<1 && Math.abs(desktopAlignment.title-desktopAlignment.properties)<1,'description and fields align with first title letter');
  await page.screenshot({path:`/tmp/fg-definition-modal-${name}.png`});
  for(const id of ['protocols','mtu'])await page.getByTestId('diagnostic-finding-'+id).locator('summary').click();
  const columns=await page.locator('[data-testid="diagnostic-finding-protocols"] .definition-row, [data-testid="diagnostic-finding-mtu"] .definition-row').evaluateAll(elements=>elements.map(el=>({key:el.querySelector('dt').getBoundingClientRect().toJSON(),value:el.querySelector('dd').getBoundingClientRect().toJSON()})));
  assert.ok(columns.length>=4 && columns.every(row=>Math.abs(row.key.width*2-row.value.width)<1),'TCP/UDP and MTU use 1:2 key/value columns');
  assert.ok(columns.every(row=>Math.abs(row.value.x-columns[0].value.x)<1),'value boundary matches between different checks');
  await page.getByTestId('diagnostic-finding-protocols').scrollIntoViewIfNeeded();
  await page.screenshot({path:`/tmp/fg-definition-protocols-mtu-${name}.png`});

  await page.setViewportSize({width:390,height:844});
  assert.equal(await identity.locator('h4').evaluate(el=>getComputedStyle(el).fontSize),'16px');
  const mobile=await identity.evaluate(el=>({container:el.clientWidth,wrapper:el.querySelector('.diagnostic-properties').getBoundingClientRect().width}));
  assert.ok(Math.abs(mobile.wrapper-mobile.container)<1,'mobile identity uses full width');
  const stacked=await page.locator('dialog[open] .definition-row').evaluateAll(elements=>elements.map(el=>({key:el.querySelector('dt').getBoundingClientRect().toJSON(),value:el.querySelector('dd').getBoundingClientRect().toJSON(),dots:getComputedStyle(el.querySelector('dt'),'::after').display})));
  assert.ok(stacked.every(row=>row.value.y>=row.key.bottom && Math.abs(row.key.x-row.value.x)<1 && row.dots==='none'),'every mobile pair is a row with key above value and no dots');
  await page.getByTestId('diagnostic-finding-protocols').scrollIntoViewIfNeeded();
  const mobileHeaders=await page.locator('dialog[open] .diagnostic-finding summary').evaluateAll(elements=>elements.map(el=>{
   const title=el.querySelector('.diagnostic-finding-title'),icon=el.querySelector('.diagnostic-finding-icon'),status=el.querySelector('.diagnostic-status-text'),chevron=el.querySelector('.diagnostic-result-state .app-icon');
   return {title:title.getBoundingClientRect().toJSON(),icon:icon.getBoundingClientRect().toJSON(),lineHeight:parseFloat(getComputedStyle(title).lineHeight),statusClip:getComputedStyle(status).clipPath,statusWidth:status.getBoundingClientRect().width,chevron:chevron.getBoundingClientRect().toJSON()};
  }));
  assert.ok(mobileHeaders.every(row=>row.statusClip==='inset(50%)' && row.statusWidth===1),'mobile status text is visually hidden and remains accessible');
  assert.ok(mobileHeaders.every(row=>Math.abs(row.icon.y+row.icon.height/2-row.title.y-row.lineHeight/2)<1),'status icons align with first title line');
  assert.ok(mobileHeaders.every(row=>row.chevron.x>=row.title.right && Math.abs(row.chevron.y-row.icon.y)<1),'mobile chevrons stay on the right of the first title line');
  await page.screenshot({path:`/tmp/fg-definition-modal-${name}-mobile.png`});
  await page.setViewportSize({width:320,height:844});
  const wrapped=await page.locator('dialog[open] .diagnostic-finding summary').evaluateAll(elements=>elements.map(el=>{
   const title=el.querySelector('.diagnostic-finding-title'),icon=el.querySelector('.diagnostic-finding-icon'),lineHeight=parseFloat(getComputedStyle(title).lineHeight);
   return {multiline:title.getBoundingClientRect().height>lineHeight+1,offset:icon.getBoundingClientRect().y+icon.getBoundingClientRect().height/2-title.getBoundingClientRect().y-lineHeight/2};
  }).filter(row=>row.multiline));
  assert.ok(wrapped.length>0 && wrapped.every(row=>Math.abs(row.offset)<1),'multiline title icons remain centered on first line');

  assert.deepEqual(errors,[]);console.log(`${name}: dotted leaders, shared columns, wrapping, responsive/vertical layout, empty/zero/false values, slots and real diagnostics passed`);
 }finally{await browser.close();}
}

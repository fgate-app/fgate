import {chromium,webkit} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6010';
const cases=[['en','12/05/2026'],['ru','05.12.2026'],['zh-CN','2026/12/05']];
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
 const browser=await engine.launch(name==='chromium'?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage({timezoneId:'UTC'}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  for(const [locale,expected] of cases){
   await page.goto(`${base}/iframe.html?id=diagnostics-check-texts--blocklist&viewMode=story&globals=locale:${locale}`);
   await page.locator('.diagnostic-finding[open] .definition-row').first().waitFor();
   const date=page.locator('.diagnostic-finding .definition-row').nth(1).locator('dd');
   assert.equal(await date.innerText(),expected,`${name} ${locale}: list date`);
   await page.goto(`${base}/iframe.html?id=diagnostics-check-texts--website-hosting&viewMode=story&globals=locale:${locale}`);
   const negative=page.locator('.diagnostic-text-example').nth(3);await negative.waitFor();
   assert.doesNotMatch(await negative.innerText(),/cloudflare/i,'negative result contains no Cloudflare mentions');
   const addressRow=negative.locator('.definition-row').first();
   assert.equal(await addressRow.locator('dd').innerText(),'192.0.2.10');
   assert.equal(await addressRow.locator('dt').innerText(),({en:'Website IP addresses',ru:'IP-адреса сайта','zh-CN':'网站 IP 地址'})[locale]);
   assert.equal(await negative.getByRole('link').count(),0,'negative result has no Cloudflare source link');
   assert.match(await page.locator('.diagnostic-text-example').nth(1).innerText(),/Cloudflare/,'positive match keeps the service name');
   if(locale==='ru'){await negative.scrollIntoViewIfNeeded();await page.screenshot({path:`/tmp/fg-hosting-neutral-${name}.png`});}
   await page.goto(`${base}/iframe.html?id=components-gateway-diagnostics-dialog--all-checks-enabled&viewMode=story&globals=locale:${locale}`);
   await page.getByTestId('diagnostic-summary').waitFor();
   const reference=page.getByTestId('diagnostic-finding-website-hosting:example.com');await reference.waitFor();await reference.locator('summary').click();
   assert.equal(await reference.evaluate(el=>el.previousElementSibling?.dataset.testid),'diagnostic-finding-websites:example.com','hosting follows this domain’s availability check');
   assert.equal(await reference.getByRole('link').count(),0,'hosting reference contains no source link');
   assert.equal(await page.getByTestId('diagnostic-cdn').count(),0,'no loose reference block outside details');
   if(locale==='ru'){
    assert.ok((await reference.innerText()).includes('В этой проверке не удалось получить адрес сервера сайта.'));
    await reference.scrollIntoViewIfNeeded();await page.screenshot({path:`/tmp/fg-hosting-${name}.png`});
   }

   const expectedTimestamp=new Intl.DateTimeFormat(locale,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'UTC'}).format(new Date('2026-12-05T13:14:15Z'));
   assert.ok((await reference.innerText()).includes(expectedTimestamp),`${name} ${locale}: reference timestamp`);
   const downloaded=page.waitForEvent('download');await page.getByTestId('diagnostic-export').click();
   const report=JSON.parse(await readFile(await (await downloaded).path(),'utf8'));
   assert.equal(report.targetReports[0].blocklist.updatedAt,'2026-12-05T00:00:00Z');
   assert.equal(report.targetReports[0].cdn.metadata.fetchedAt,'2026-12-05T13:14:15Z');
  }
  assert.deepEqual(errors,[]);console.log(`${name}: all three locales, list dates, reference timestamps and unchanged JSON export passed`);
 }finally{await browser.close();}
}

import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const english=JSON.parse(readFileSync(new URL('../web/src/locales/en.json',import.meta.url),'utf8'));
import {diagnosticCatalogs,catalogCards} from '../web/src/stories/diagnostic-fixtures.js';

const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6010';
const slugs={hosting:'website-hosting',websites:'website-availability',configuration:'connection-settings',blocklist:'blocklist',xray:'xray-connection',serverDns:'server-dns',serverResolvers:'server-resolvers',server:'server-reachability',packets:'server-packets',serverRoute:'server-route',fingerprints:'tls-fingerprints',records:'tls-record-splitting',strategies:'dpi-strategies',pathComparison:'connection-paths',internet:'direct-internet',dnsDirect:'dns-direct',dnsGateway:'dns-gateway',sniDirect:'sni-direct',sniGateway:'sni-gateway',downloads:'file-downloads',websiteData:'website-data',geph:'geph',lantern:'lantern',tor:'tor',protocols:'tcp-and-udp',mtu:'route-mtu',http3:'http-3',tlsVersions:'tls-versions',pairedTransfer:'paired-download',speedtest:'speedtest',investigation:'failure-investigation',repeatedServer:'repeated-server-checks',repeatedPackets:'repeated-packet-checks'};
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 for(const key of Object.keys(diagnosticCatalogs)){
  await page.goto(`${base}/iframe.html?id=diagnostics-check-texts--${slugs[key]}&viewMode=story&globals=locale:en;theme:dark`);
  await page.locator('.diagnostic-text-example').first().waitFor();
  const expected=catalogCards(key);
  assert.equal(await page.locator('.diagnostic-finding[open]').count(),expected.length,key);
  const actual=await page.locator('.diagnostic-text-catalog').innerText();
  for(const {card} of expected)assert.ok(actual.includes(english[card.title] || card.title),`${key}: ${card.title}`);
  assert.doesNotMatch(actual,/\{(?:addresses|code|ok|total|port|bytes|duration|value|name)\}/,key);
  if(key==='fingerprints'){
   assert.equal(await page.getByTestId('fingerprint-restore').count(),1);
   await page.getByTestId('fingerprint-apply-firefox').click();
   assert.equal(await page.getByTestId('fingerprint-restore').count(),2);
   await page.getByTestId('fingerprint-restore').first().click();
   assert.equal(await page.getByTestId('fingerprint-apply-firefox').count(),1);
  }
  console.log(`PASS ${key}: ${expected.length} expanded examples`);
 }
 for(const globals of ['theme:dark;locale:ru','theme:light;locale:zh-CN']){
  await page.goto(`${base}/iframe.html?id=diagnostics-check-texts--website-availability&viewMode=story&globals=${globals}`);
  await page.locator('.diagnostic-text-example').first().waitFor();
  assert.equal(await page.locator('.diagnostic-finding[open]').count(),catalogCards('websites').length);
  assert.ok(!(await page.locator('.diagnostic-text-catalog').innerText()).includes('The website opened through the selected connection.'));
  if(globals.includes('locale:ru'))await page.screenshot({path:'/tmp/fg-diagnostic-text-catalog.png'});
 }
 for(const slug of ['multiple-domains','all-checks-enabled']){
  await page.goto(`${base}/iframe.html?id=components-gateway-diagnostics-dialog--${slug}&viewMode=story&globals=locale:ru`);
  await page.getByTestId('diagnostic-summary').waitFor();
  assert.equal(await page.locator('.diagnostic-domain-group').count(),4,'gateway + 3 domains');
  for(const domain of ['example.com','example.org','example.net'])await page.getByTestId('diagnostic-group-'+domain).waitFor();
  if(slug==='all-checks-enabled'){
   for(const id of ['server','server-resolvers','packets','mtu','tls-fingerprints','tls-records','protocols','speedtest','paired-transfer'])await page.getByTestId('diagnostic-finding-'+id).waitFor();
   await page.screenshot({path:'/tmp/fg-diagnostic-all-checks.png'});
   const download=page.waitForEvent('download');await page.getByTestId('diagnostic-export').click();assert.equal((await download).suggestedFilename(),'freedomgate-diagnostics.json');
   await page.setViewportSize({width:390,height:844});
   await page.locator('.diagnostic-finding summary').first().click();
   const body=page.locator('.app-dialog-body');
   assert.ok(await body.evaluate(el=>el.scrollHeight>el.clientHeight));
   await page.screenshot({path:'/tmp/fg-diagnostic-all-checks-mobile.png'});
   await page.getByTestId('diagnostic-retry').click();await page.getByTestId('diagnostic-settings').waitFor();
   assert.equal(await page.locator('[data-testid="diagnostic-settings"] input[role="switch"]:not(:checked)').count(),0,'all switches remain enabled on Retry');
  }
 }
 assert.deepEqual(errors,[]);
 console.log('PASS locales, TLS apply/restore demo, multi-domain and all-checks modals, export, mobile scroll and retry');
}finally{await browser.close();}

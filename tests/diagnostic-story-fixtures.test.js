import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diagnosticCatalogs,catalogCards,allChecksReport} from '../web/src/stories/diagnostic-fixtures.js';
import {diagnosticGroups} from '../shared/diagnostic-summary.js';

test('diagnostic text catalogs exercise every check message from the real summary and evidence',()=>{
 const texts=new Set();
 function collect(value){if(typeof value==='string')texts.add(value);else if(value && typeof value==='object')Object.values(value).forEach(collect);}
 for(const key of Object.keys(diagnosticCatalogs)){
  const cards=catalogCards(key);assert.ok(cards.length,key);
  assert.equal(cards.length,diagnosticCatalogs[key].variants.length,`${key}: a scenario did not produce its intended card`);
  cards.forEach(({card})=>collect(card));
 }
 for(const file of ['diagnostic-summary.js','diagnostic-evidence.js','proxy-flow-evidence.js']){
  // The overall verdict is covered by the modal stories, not a check card.
  const source=readFileSync(new URL('../shared/'+file,import.meta.url),'utf8').split('export function diagnosticOverview')[0];
  const keys=[...source.matchAll(/'([^'\n]+)'/g)].map(match=>match[1]).filter(value=>/^[A-Z]/.test(value) && value.includes(' '));
  for(const key of keys)assert.ok(texts.has(key),`${file}: missing catalog text: ${key}`);
 }
});

test('all-checks modal has distinct domains and results for every enabled option',()=>{
 const groups=diagnosticGroups(allChecksReport),ids=new Set(groups.flatMap(group=>group.cards.map(card=>card.id.split(':')[0])));
 assert.equal(groups.filter(group=>group.domain).length,3);
 for(const id of ['dns-identity','server','server-resolvers','packets','mtu','tls-fingerprints','tls-records','protocols','speedtest','paired-transfer','blocklist','internet','dns-direct','dns-gateway','sni-direct','sni-gateway','downloads','tls-versions','http3','websites'])assert.ok(ids.has(id),id);
 assert.deepEqual(allChecksReport.targetReports.map(row=>new URL(row.attempts[0].url).hostname),allChecksReport.domains);
});

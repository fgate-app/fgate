import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diagnosticHosting} from '../web/src/lib/diagnostic-hosting.js';
import {diagnosticCatalogs,catalogCards} from '../web/src/stories/diagnostic-fixtures.js';
const metadata={loaded:true,fetchedAt:'2026-12-05T13:14:15Z',sha256:'123456789'};
test('hosting reference never treats missing data as a connection failure or a blocking cause',()=>{
 for(const row of [{}, {metadata,addresses:[]}, {metadata,addresses:[{state:'unavailable',reason:'synthetic-dns-address'}]}])assert.equal(diagnosticHosting(row).state,'unavailable');
 const match=diagnosticHosting({metadata,addresses:[{address:'192.0.2.1',state:'in-source'}]});assert.equal(match.state,'ok');assert.equal(match.statusMessage,'Cloudflare detected');
 const other=diagnosticHosting({metadata,addresses:[{address:'192.0.2.1',state:'not-in-source'}]});assert.equal(other.state,'ok');assert.equal(other.statusMessage,'Hosting service not identified');assert.doesNotMatch(JSON.stringify(other),/cloudflare/i);assert.equal(other.reference,undefined);
 assert.equal(other.rows[0].label,'Website IP addresses');assert.equal(other.rows[0].params.addresses,'192.0.2.1');
 const multiple=diagnosticHosting({metadata,addresses:[{address:'192.0.2.1',state:'not-in-source'},{address:'2001:db8::1',state:'not-in-source'}]});
 assert.equal(multiple.rows[0].params.addresses,'192.0.2.1, 2001:db8::1');
 const original={metadata,addresses:[{address:'192.0.2.1',state:'in-source'}]},before=structuredClone(original);diagnosticHosting(original);assert.deepEqual(original,before);
});
test('every hosting message is translated and has an expanded story example',()=>{
 const source=readFileSync(new URL('../web/src/lib/diagnostic-hosting.js',import.meta.url),'utf8');
 const keys=[...source.matchAll(/'([^'\n]+)'/g)].map(match=>match[1]).filter(value=>/^[A-Z]/.test(value) && value.includes(' '));
 const values=new Set();function collect(value){if(typeof value==='string')values.add(value);else if(value && typeof value==='object')Object.values(value).forEach(collect);}
 catalogCards('hosting').forEach(row=>{collect(row.card);assert.equal(row.card.reference,undefined);});assert.equal(catalogCards('hosting').length,diagnosticCatalogs.hosting.variants.length);
 for(const locale of ['en','ru','zh-CN']){
  const dictionary=JSON.parse(readFileSync(new URL('../web/src/locales/'+locale+'.json',import.meta.url),'utf8'));
  for(const key of keys){assert.ok(dictionary[key],`${locale}: ${key}`);assert.ok(values.has(key),`missing story: ${key}`);}
 }
});

test('no Cloudflare mention without a confirmed match, including incomplete and unavailable data',()=>{
 for(const row of [{},{metadata,addresses:[]},{metadata:{loaded:false},addresses:[{address:'192.0.2.1',state:'unavailable'}]},{metadata,addresses:[{address:'192.0.2.1',state:'not-in-source'},{address:'198.18.0.1',state:'unavailable',reason:'synthetic-dns-address'}]}])assert.doesNotMatch(JSON.stringify(diagnosticHosting(row)),/cloudflare/i);
});

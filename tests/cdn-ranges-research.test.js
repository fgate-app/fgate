import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {CdnRangesResearch,parseCdnResponse,limits} from './research/cdn-ranges.mjs';import {createResourceFetch} from '../server/resource-fetch.js';
const payload=(etag='fixture-a',v4=['104.16.0.0/13'],v6=['2606:4700::/32'])=>Buffer.from(JSON.stringify({success:true,errors:[],result:{etag,ipv4_cidrs:v4,ipv6_cidrs:v6}}));
const response=body=>new Response(body),fixture=fn=>{const directory=mkdtempSync(join(tmpdir(),'fg-cdn-test-'));return Promise.resolve().then(()=>fn(directory)).finally(()=>rmSync(directory,{recursive:true,force:true}));};
test('CDN lookup covers IPv4 boundaries, compressed/expanded IPv6 and IPv4-mapped forms',()=>fixture(async directory=>{
 const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(payload())});await cache.update();const {lookup}=cache.snapshot();
 for(const ip of ['104.16.0.0','104.23.255.255','2606:4700::','2606:4700:ffff:ffff:ffff:ffff:ffff:ffff','2606:4700:0000:0000:0000:0000:0000:0001','::ffff:104.16.0.1'])assert.equal(lookup(ip).state,'in-source',ip);
 for(const ip of ['104.15.255.255','104.24.0.0','2606:46ff:ffff:ffff:ffff:ffff:ffff:ffff','2606:4701::','1.1.1.1','127.0.0.1'])assert.equal(lookup(ip).state,'not-in-source',ip);
 for(const ip of ['example.com','https://104.16.0.1','[2606:4700::1]','fe80::1%eth0',null,{},'0104.16.0.1'])assert.equal(lookup(ip).reason,'invalid-ip');
}));
test('missing data is unknown, not a claim that an IP is outside every CDN',()=>fixture(directory=>{const snap=new CdnRangesResearch({directory}).snapshot();assert.equal(snap.lookup('104.16.0.1').reason,'list-unavailable');assert.equal(snap.metadata.loaded,false);}));
test('malformed, empty, mixed-family, default-route and oversized updates are rejected',()=>{
 const bad=[Buffer.from('<html>blocked</html>'),Buffer.from('{'),payload('',[],[]),payload('v',[],['2606:4700::/32']),payload('v',['::/32']),payload('v',['0.0.0.0/0']),payload('v',['104.16.0.0/33']),payload('v',undefined,['::/0']),payload('v',undefined,['2606:4700::/129']),payload('v',['104.16.0.0/013']),payload('v',['104.16.0.0/13/9']),payload('v',Array(2049).fill('104.16.0.0/13')),Buffer.alloc(limits.bytes+1)];
 for(const data of bad)assert.throws(()=>parseCdnResponse(data),{code:'CDN_INVALID'});
 const failed=JSON.parse(payload());failed.success=false;assert.throws(()=>parseCdnResponse(Buffer.from(JSON.stringify(failed))));failed.success=true;failed.errors=[{code:1}];assert.throws(()=>parseCdnResponse(Buffer.from(JSON.stringify(failed))));
});
test('successful update replaces both families; an active diagnostic keeps its original snapshot',()=>fixture(async directory=>{
 let data=payload();const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(data)});await cache.update();const old=cache.snapshot();data=payload('fixture-b',['103.21.244.0/22'],['2400:cb00::/32']);await cache.update();assert.equal(old.lookup('104.16.0.1').state,'in-source');assert.equal(cache.snapshot().lookup('104.16.0.1').state,'not-in-source');assert.equal(cache.snapshot().lookup('2400:cb00::1').state,'in-source');assert.equal(cache.snapshot().metadata.upstreamEtag,'fixture-b');
}));
test('network, HTTP, truncated and oversized response failures preserve disk data exactly',()=>fixture(async directory=>{
 const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(payload())});await cache.update();const previous=readFileSync(join(directory,'current.json'));
 for(const fetchImpl of [async()=>{throw Error('offline');},async()=>new Response('failure',{status:503}),async()=>response('{'),async()=>response(Buffer.alloc(limits.bytes+1)),async()=>response(payload('bad',[],[]))]){cache.fetchImpl=fetchImpl;await assert.rejects(cache.update());assert.deepEqual(readFileSync(join(directory,'current.json')),previous);assert.equal(cache.snapshot().lookup('104.16.0.1').state,'in-source');}assert.equal(readdirSync(directory).some(x=>x.endsWith('.tmp')),false);
}));
test('failed atomic commit retains old cache and releases the update guard',()=>fixture(async directory=>{
 const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(payload())});await cache.update();const before=readFileSync(join(directory,'current.json'));const broken=new CdnRangesResearch({directory,fetchImpl:async()=>response(payload('new')),commit:()=>{throw Error('Disk full');}});await assert.rejects(broken.update());assert.deepEqual(readFileSync(join(directory,'current.json')),before);await cache.update();
}));
test('a damaged current cache falls back to verified previous data; both damaged means unavailable',()=>fixture(async directory=>{
 let bytes=payload();const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(bytes)});await cache.update();bytes=payload('b',['103.21.244.0/22']);await cache.update();const path=join(directory,'current.json'),current=JSON.parse(readFileSync(path));current.ipv4=['8.8.8.0/24'];writeFileSync(path,JSON.stringify(current));assert.equal(cache.snapshot().metadata.cacheState,'previous');assert.equal(cache.snapshot().lookup('104.16.0.1').state,'in-source');writeFileSync(join(directory,'previous.json'),'broken');assert.equal(cache.snapshot().metadata.loaded,false);
}));
test('old or future-dated snapshots are labelled stale without an implicit network request',()=>fixture(async directory=>{
 let clock=Date.parse('2026-11-28T00:00:00.000Z');const cache=new CdnRangesResearch({directory,now:()=>clock,fetchImpl:async()=>response(payload())});await cache.update();clock+=limits.staleMs+1;assert.equal(cache.snapshot().metadata.stale,true);clock=Date.parse('2026-11-27T00:00:00.000Z');assert.equal(cache.snapshot().metadata.stale,true);
}));
test('concurrent updater instances sharing a directory do not race in the same process',()=>fixture(async directory=>{
 let unblock;const pending=new Promise(resolve=>{unblock=resolve;}),cache=new CdnRangesResearch({directory,fetchImpl:async()=>{await pending;return response(payload());}});const first=cache.update();await assert.rejects(new CdnRangesResearch({directory}).update(),{code:'CDN_BUSY'});unblock();await first;
}));
test('range normalization removes duplicate entries and preserves source revision',()=>{const parsed=parseCdnResponse(payload('revision',['104.16.0.0/13','104.16.0.0/13'],['2606:4700::/32','2606:4700::/32']));assert.equal(parsed.ipv4.length,1);assert.equal(parsed.ipv6.length,1);assert.equal(parsed.upstreamEtag,'revision');});
test('shared resource downloader retries invalid direct data through a gateway',()=>fixture(async directory=>{
 const paths=[],fetchImpl=createResourceFetch({gateways:()=>[{id:'fixture',port:28001,secret:'fixture-secret-value'}],request:async(url,{gateway})=>{paths.push(gateway?.id || 'direct');return {status:200,headers:new Headers(),body:gateway?payload():Buffer.from('<html>blocked</html>')};}});const cache=new CdnRangesResearch({directory,fetchImpl});await cache.update();assert.deepEqual(paths,['direct','fixture']);assert.equal(cache.snapshot().metadata.counts.ipv4,1);
}));
test('real filesystem rename failure leaves current cache intact and removes temporary files',()=>fixture(async directory=>{
 const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(payload())});await cache.update();const before=readFileSync(join(directory,'current.json'));const {mkdirSync}=await import('node:fs');mkdirSync(join(directory,'previous.json'));await assert.rejects(cache.update());assert.deepEqual(readFileSync(join(directory,'current.json')),before);assert.equal(readdirSync(directory).some(x=>x.endsWith('.tmp')),false);assert.equal(cache.snapshot().metadata.loaded,true);
}));
test('interrupted response stream never replaces a usable snapshot',()=>fixture(async directory=>{
 const cache=new CdnRangesResearch({directory,fetchImpl:async()=>response(payload())});await cache.update();const before=readFileSync(join(directory,'current.json'));cache.fetchImpl=async()=>new Response(new ReadableStream({start(controller){controller.enqueue(Buffer.from('{'));controller.error(Error('Connection lost'));}}));await assert.rejects(cache.update());assert.deepEqual(readFileSync(join(directory,'current.json')),before);
}));

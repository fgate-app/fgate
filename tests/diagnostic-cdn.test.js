import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CdnRanges} from '../server/cdn-ranges.js';
import {diagnosticCdn} from '../server/diagnostic-cdn.js';
import {DomainListUpdates} from '../server/domain-list-updates.js';
import {diagnoseDomains} from '../server/domain-diagnostics.js';
import {diagnosticGroups,diagnosticOverview} from '../shared/diagnostic-summary.js';
import {exportDiagnosticReport} from '../shared/diagnostic-report.js';
const payload=()=>JSON.stringify({success:true,errors:[],result:{etag:'fixture',ipv4_cidrs:['104.16.0.0/13'],ipv6_cidrs:['2606:4700::/32']}});
const fixture=async work=>{const directory=mkdtempSync(join(tmpdir(),'fg-cdn-'));try{await work(new CdnRanges({directory,fetchImpl:async()=>new Response(payload())}),directory);}finally{rmSync(directory,{recursive:true,force:true});}};
test('CDN annotations distinguish target IPs, DNS answers, fake addresses, and unavailable reference data',()=>fixture(async cache=>{
 await cache.update();const target={attempts:[{pathObservation:{target:{address:'104.16.0.1'}},remoteAddress:'127.0.0.1'}],gatewayDnsMatrix:{attempts:[{address:'1.1.1.1',answers:[{type:'AAAA',value:'2606:4700::1'},{type:'A',value:'198.18.0.1'},{type:'A',value:'10.99.0.5'},{type:'A',value:'203.0.113.1'}]}]}};
 const result=diagnosticCdn(target,cache.snapshot(),{fakeIpRanges:['10.99.0.1/16']});assert.equal(result.addresses.length,5);assert.equal(result.addresses[0].state,'in-source');assert.equal(result.addresses[1].state,'in-source');assert.deepEqual(result.addresses[1].observations,['gateway-dns-answer']);assert.equal(result.addresses[2].reason,'synthetic-dns-address');assert.equal(result.addresses[3].reason,'synthetic-dns-address');assert.equal(result.addresses[4].state,'not-in-source');assert.equal(result.metadata.terms,'https://www.cloudflare.com/website-terms/');
 assert.equal(diagnosticCdn({},cache.snapshot()).reason,'target-ip-unobserved');
}));
test('one immutable CDN snapshot annotates multiple domains without changing gateway assessment or JSON evidence',()=>fixture(async cache=>{
 await cache.update();const cdn=cache.snapshot();let calls=0;
 const services={cdn,prepare:async()=>{},identity:()=>({}),gateway:async({targets})=>{calls++;if(calls===1){cache.fetchImpl=async()=>new Response(payload().replace('104.16.0.0/13','103.21.244.0/22'));await cache.update();}return {attempts:[{url:targets[0],outcome:'ok',pathObservation:{state:'verified',target:{address:calls===3?'203.0.113.1':'104.16.0.1'}}}]};}};
 const report=await diagnoseDomains({domains:['a.example','b.example','c.example'],local:true,checks:{},profile:{engine:'direct'},services});
 assert.equal(report.outcome,'ok');assert.equal(report.targetReports[0].cdn.addresses[0].state,'in-source');assert.equal(report.targetReports[1].cdn.addresses[0].state,'in-source');assert.equal(report.targetReports[2].cdn.addresses[0].state,'not-in-source');assert.equal(cache.snapshot().lookup('104.16.0.1').state,'not-in-source');
 assert.equal(diagnosticOverview(report).state,'ok');assert.equal(diagnosticGroups(report).find(group=>group.domain).cdn.metadata.sha256,cdn.metadata.sha256);
 const row=exportDiagnosticReport(report).targetReports[0].cdn.addresses[0];assert.equal(row.address,'104.16.0.1');assert.equal(row.matchedCidr,'104.16.0.0/13');assert.equal(row.upstreamEtag,'fixture');assert.ok(row.sha256);assert.ok(row.fetchedAt);assert.equal(row.stale,false);
}));
test('CDN module uses the shared update lifecycle and rejects changed or invalid candidates atomically',()=>fixture(async(cache,directory)=>{
 const updates=new DomainListUpdates({id:'cdn-ranges',current:()=>cache.snapshot().metadata.sha256,details:()=>cache.snapshot().metadata,check:async()=>(await cache.inspect()).sha256,update:(version,progress)=>cache.update({expected:version,...progress})});
 updates.start('check');await updates.task;assert.equal(updates.row.state,'available');assert.equal(cache.snapshot().metadata.loaded,false);const version=updates.row.candidate.version;updates.start('update',version);await updates.task;assert.equal(updates.snapshot().loaded,true);assert.equal(updates.row.state,'updated');
 const before=readFileSync(join(directory,'current.json'));cache.fetchImpl=async()=>new Response(payload().replace('104.16.0.0/13','103.21.244.0/22'));await assert.rejects(cache.update({expected:version}));assert.deepEqual(readFileSync(join(directory,'current.json')),before);
 updates.start('check');await updates.task;cache.fetchImpl=async()=>new Response('blocked');updates.start('update',updates.row.candidate.version);await updates.task;assert.equal(updates.row.state,'error');assert.equal(updates.snapshot().loaded,true);assert.deepEqual(readFileSync(join(directory,'current.json')),before);
}));
test('CDN reference is an independently updateable module over the authenticated API',()=>fixture(async cache=>{
 const {Store}=await import('../server/store.js'),{createServer}=await import('../server/index.js');const store=new Store(':memory:');let helperCalls=0;
 const server=createServer(store,{diagnosticCdn:cache,modulesHelper:async()=>{helperCalls++;return {ok:true,modules:[]};}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/';
 try{
  const setup=await fetch(base+'auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'test password 12345'})}),auth=await setup.json(),headers={'Content-Type':'application/json',Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':auth.csrf};
  const post=body=>fetch(base+'modules',{method:'POST',headers,body:JSON.stringify({...body,id:'cdn-ranges'})});
  const row=async()=>(await(await fetch(base+'modules',{headers})).json()).modules.find(row=>row.id==='cdn-ranges');
  assert.equal((await row()).loaded,false);assert.equal((await post({op:'update',version:'unverified'})).status,409);assert.equal((await post({op:'check'})).status,202);
  for(let i=0;i<30 && (await row()).state==='checking';i++)await new Promise(resolve=>setTimeout(resolve,10));
  const candidate=(await row()).candidate.version,before=helperCalls;assert.equal((await post({op:'update',version:candidate})).status,202);assert.equal(helperCalls,before);
  for(let i=0;i<30 && ['downloading','installing'].includes((await row()).state);i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal((await row()).loaded,true);assert.equal((await row()).current,candidate.slice(0,7));assert.deepEqual(store.routeGroups(),[]);
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();}
}));
test('missing CDN data never interrupts diagnostics, including endpoint-only failures',()=>fixture(async cache=>{
 const report=await diagnoseDomains({domains:['a.example'],checks:{endpoint:true},profile:{engine:'xray'},services:{cdn:cache.snapshot(),prepare:async()=>{},identity:()=>({}),endpoint:async()=>({state:'failed',complete:true,addresses:['203.0.113.1']}),endpointDetailed:async()=>({state:'failed',complete:true,addresses:['203.0.113.1']}),gateway:()=>{throw Error('Website must not be probed');}}});
 assert.equal(report.phase,'endpoint-only');assert.equal(report.targetReports,undefined);assert.equal(report.progress.state,'completed');
 const result=diagnosticCdn({attempts:[{pathObservation:{target:{address:'104.16.0.1'}}}]},cache.snapshot());assert.equal(result.addresses[0].reason,'list-unavailable');
}));

test('unchanged reference data can be refreshed when stale without hiding its installed version',()=>fixture(async cache=>{
 let clock=Date.parse('2026-12-01T00:00:00Z');cache.now=()=>clock;await cache.update();const digest=cache.snapshot().metadata.sha256;clock+=8*86400000;
 const updates=new DomainListUpdates({id:'cdn-ranges',current:()=>cache.snapshot().metadata.sha256,needsRefresh:()=>cache.snapshot().metadata.stale,check:async()=>(await cache.inspect()).sha256,update:(version,progress)=>cache.update({expected:version,...progress})});
 updates.start('check');await updates.task;assert.equal(updates.row.state,'available');assert.equal(updates.snapshot().current,digest.slice(0,7));updates.start('update',digest);await updates.task;assert.equal(cache.snapshot().metadata.stale,false);
}));

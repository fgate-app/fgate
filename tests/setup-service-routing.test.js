import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serviceCandidates,selectServiceGateway,serviceTestDomains,createSetupServiceProbe,reusableServiceResult} from '../web/src/lib/setup-service-routing.js';
const gateways=[{id:'d',engine:'direct'},{id:'tor',engine:'tor'},{id:'dpi',engine:'zapret'},{id:'lantern',engine:'lantern'},{id:'vpn',engine:'xray'}];
test('VPNs are tried first; video then tries DPI; other services prefer Lantern/Tor',()=>{
 for(const video of [false,true])assert.equal(serviceCandidates({video},gateways)[0].gateway.id,'vpn');
 const local=gateways.slice(0,-1);assert.equal(serviceCandidates({video:true},local)[0].gateway.id,'dpi');assert.equal(serviceCandidates({},local)[0].gateway.id,'lantern');
 assert.deepEqual([...new Set(serviceCandidates({},gateways).map(row=>row.gateway.id))],['vpn','lantern','tor','dpi']);
 assert.deepEqual([...new Set(serviceCandidates({video:true},gateways).map(row=>row.gateway.id))],['vpn','dpi','tor','lantern']);
 assert.ok(serviceCandidates({},local).every(row=>row.gateway.engine!=='direct'));
 assert.equal(serviceCandidates({video:true},local).filter(row=>row.gateway.id==='dpi').length,6);
});
test('DPI strategies are tested individually, stop at the first success and preserve the winning strategy',async()=>{
 const seen=[];const result=await selectServiceGateway({video:true},gateways,{probe:async request=>{seen.push(request);return {ok:request.strategy==='nfqws2'};}});
 assert.equal(seen[0].gateway.id,'vpn');assert.equal(result.gatewayId,'dpi');assert.equal(result.strategy,'nfqws2');assert.equal(result.fallback,false);
 assert.equal(new Set(seen.filter(row=>row.strategy).map(row=>row.strategy)).size,5);
});
test('partial evidence and probe errors do not win; exhausting candidates explicitly falls back to direct',async()=>{
 const result=await selectServiceGateway({},gateways,{probe:async()=>{throw Error('unreachable');}});assert.equal(result.gatewayId,'builtin-direct');assert.equal(result.fallback,true);
 const empty=await selectServiceGateway({},[],{probe:()=>{throw Error('unexpected');}});assert.equal(empty.fallback,true);
 const controller=new AbortController();await assert.rejects(selectServiceGateway({},gateways,{signal:controller.signal,probe:async()=>{controller.abort();return {ok:true};}}),{name:'AbortError'});
});
test('domain samples come from effective rules, omit IP/regex/keyword entries and exclusions, and stay bounded',()=>{
 assert.deepEqual(serviceTestDomains(['excluded.example','exclude:excluded.example','regexp:.*','keyword:example','192.0.2.1','full:one.example','two.example','two.example','three.example','four.example']),['one.example','two.example','three.example']);
 assert.deepEqual(serviceTestDomains(['keyword:youtube']),[]);
 assert.deepEqual(serviceTestDomains(['youtube.com','exclude:bad.youtube.com'],['www.youtube.com','bad.youtube.com','unrelated.example']),['www.youtube.com']);
});
test('real adapter uses existing diagnostics with actual rule domains, requires every verified response and never mutates global zapret',async()=>{
 const calls=[];let failed=false,verified=true;
 const probe=createSetupServiceProbe(async(path,options)=>{calls.push([path,options]);if(path.startsWith('domain-lists/'))return {domains:['full:a.example','b.example']};return {progress:{state:'completed'},targetReports:['a.example','b.example'].map(domain=>({domain,path:{engineVerified:verified,chain:[{id:'vpn'}]},attempts:[{outcome:failed&&domain==='b.example'?'failed':'ok'}]}))};});
 const request={service:{id:'youtube'},gateway:{id:'vpn'},signal:new AbortController().signal};assert.equal((await probe(request)).ok,true);
 failed=true;assert.equal((await probe(request)).ok,false);failed=false;verified=false;assert.equal((await probe(request)).ok,false);
 assert.deepEqual(JSON.parse(calls[1][1].body),{domains:['a.example','b.example'],dns:false,endpoint:false});assert.equal(calls.filter(([path])=>path.startsWith('domain-lists/')).length,1);
 assert.equal((await probe({...request,strategy:'nfqws2'})).reason,'isolated-strategy-probe-unavailable');assert.ok(calls.every(([path])=>!path.includes('autotune')));
});

test('isolated DPI hook receives only rule domains and strategy; absent lists never trigger a generic control URL',async()=>{
 let actual;const probe=createSetupServiceProbe(async()=>({domains:['youtube.com']}),{probeStrategy:async request=>{actual=request;return {strategy:request.strategy,progress:{state:'completed'},targetReports:request.domains.map(domain=>({domain,path:{engineVerified:true,chain:[{id:request.gateway.id}]},attempts:[{outcome:'ok'}]}))};}});
 assert.equal((await probe({service:{id:'youtube',domains:['www.youtube.com']},gateway:{id:'dpi'},strategy:'youtube'})).ok,true);assert.deepEqual(actual.domains,['www.youtube.com']);assert.equal(actual.strategy,'youtube');
 let requests=0;const absent=createSetupServiceProbe(async()=>{requests++;return {domains:['keyword:youtube']};});assert.equal((await absent({service:{id:'youtube'},gateway:{id:'vpn'}})).reason,'rule-domains-unavailable');await absent({service:{id:'youtube'},gateway:{id:'other'}});assert.equal(requests,1);
});

test('disabled, unavailable and duplicate gateways never become candidates',()=>{
 const rows=[...gateways,{id:'vpn',engine:'xray'},{id:'off',engine:'xray',enabled:false},{id:'dead',engine:'xray',status:'unavailable'},null,{id:'invalid'}];
 assert.equal(serviceCandidates({},rows).filter(row=>row.gateway.id==='vpn').length,1);assert.ok(serviceCandidates({},rows).every(row=>!['off','dead','invalid'].includes(row.gateway.id)));
});
test('a hanging probe is bounded and an already-cancelled search starts no operation',async()=>{
 let calls=0;const result=await selectServiceGateway({},[{id:'vpn',engine:'xray'}],{probe:()=>{calls++;return new Promise(()=>{});},attemptTimeoutMs:20,budgetMs:100});assert.equal(calls,1);assert.equal(result.fallback,true);
 const controller=new AbortController();controller.abort();await assert.rejects(selectServiceGateway({},[],{probe:()=>{calls++;},signal:controller.signal}),{name:'AbortError'});assert.equal(calls,1);
});
test('the total budget stops starting more candidates',async()=>{
 let time=0,calls=0;const result=await selectServiceGateway({},gateways,{now:()=>time,budgetMs:10,probe:async()=>{calls++;time=20;return {ok:false};}});assert.equal(calls,1);assert.equal(result.fallback,true);
});
test('temporary rule-list failures expire instead of making every retry fail permanently',async()=>{
 let time=0,calls=0;const probe=createSetupServiceProbe(async path=>{if(path.startsWith('domain-lists/')){calls++;if(calls===1)throw Error('Temporary failure');return {domains:['a.example']};}return {progress:{state:'completed'},targetReports:[{domain:'a.example',path:{engineVerified:true,chain:[{id:'vpn'}]},attempts:[{outcome:'ok'}]}]};},{now:()=>time,failureCacheMs:10});
 const input={service:{id:'youtube'},gateway:{id:'vpn'}};assert.equal((await probe(input)).ok,false);assert.equal((await probe(input)).ok,false);assert.equal(calls,1);time=11;assert.equal((await probe(input)).ok,true);assert.equal(calls,2);
});
test('malformed domain lists and diagnostic reports never count as evidence',async()=>{
 assert.deepEqual(serviceTestDomains(null),[]);assert.deepEqual(serviceTestDomains(['a.example'],[null,'https://a.example/']),['a.example']);
 const probe=createSetupServiceProbe(async path=>path.startsWith('domain-lists/')?{domains:['a.example']}:{targetReports:{}});assert.equal((await probe({service:{id:'youtube'},gateway:{id:'vpn'}})).ok,false);
});

test('manual routes survive adding another gateway but not losing or reconfiguring their gateway',()=>{
 const options={signature:'new',route:'tor',gateways:[{id:'tor',revision:1},{id:'vpn'}]};
 assert.equal(reusableServiceResult({signature:'old',gatewayId:'tor',manual:true,gatewayRevision:1},options),true);
 assert.equal(reusableServiceResult({signature:'old',gatewayId:'tor',manual:false},options),false);
 assert.equal(reusableServiceResult({signature:'old',gatewayId:'tor',manual:true,gatewayRevision:0},options),false);
 assert.equal(reusableServiceResult({signature:'new',gatewayId:'tor',manual:true}, {...options,gateways:[]}),false);
 assert.equal(reusableServiceResult({signature:'new',gatewayId:'other'},options),false);
 assert.equal(reusableServiceResult({signature:'new',gatewayId:'builtin-direct',fallback:true,retryAfter:10},{...options,route:'builtin-direct',now:()=>11}),false);
});

test('rechecking an edited manual gateway tries it before unrelated automatic candidates',async()=>{
 const tried=[];const result=await selectServiceGateway({},gateways,{preferredGatewayId:'tor',probe:async request=>{tried.push(request.gateway.id);return {ok:true};}});assert.deepEqual(tried,['tor']);assert.equal(result.gatewayId,'tor');
});

test('only a completed report for the selected gateway proves every sampled domain',async()=>{
 const valid={progress:{state:'completed'},targetReports:[{domain:'a.example',path:{engineVerified:true,chain:[{id:'vpn'}]},attempts:[{outcome:'ok'}]}]};
 const input={service:{id:'youtube'},gateway:{id:'vpn'}};let report=valid;
 const probe=createSetupServiceProbe(async path=>path.startsWith('domain-lists/')?{domains:['a.example']}:report);
 assert.equal((await probe(input)).ok,true);
 for(const changed of [
  {...valid,progress:{state:'running'}},
  {...valid,path:{configChanged:true}},
  {...valid,targetReports:[{...valid.targetReports[0],path:{engineVerified:true,chain:[{id:'other'}]}}]},
  {...valid,targetReports:[null]},
  {...valid,targetReports:[...valid.targetReports,...valid.targetReports]},
  {...valid,targetReports:[{...valid.targetReports[0],attempts:[null]}]},
  {...valid,targetReports:[{...valid.targetReports[0],attempts:[{outcome:'ok',complete:false}]}]},
 ]){report=changed;assert.equal((await probe(input)).ok,false);}
});
test('invalid per-attempt timeout cannot overrun the remaining service budget', {timeout:1000}, async()=>{
 const result=await selectServiceGateway({},[{id:'vpn',engine:'xray'}],{now:()=>0,attemptTimeoutMs:NaN,budgetMs:20,probe:()=>new Promise(()=>{})});assert.equal(result.fallback,true);
});

test('DPI hooks must provide the same verified domain evidence as other gateway probes',async()=>{
 let report={ok:true};const probe=createSetupServiceProbe(async()=>({domains:['a.example']}),{probeStrategy:async()=>report});const request={service:{id:'youtube'},gateway:{id:'dpi'},strategy:'nfqws2'};assert.equal((await probe(request)).ok,false);
 report={strategy:'youtube',progress:{state:'completed'},targetReports:[{domain:'a.example',path:{engineVerified:true,chain:[{id:'dpi'}]},attempts:[{outcome:'ok'}]}]};assert.equal((await probe(request)).ok,false);report.strategy='nfqws2';assert.equal((await probe(request)).ok,true);
});

test('a working VPN precedes Geph and other built-in networks for every service',async()=>{
 const gateways=[{id:'geph',engine:'geph'},{id:'tor',engine:'tor'},{id:'dpi',engine:'zapret'},{id:'lantern',engine:'lantern'},{id:'vpn',engine:'xray'}];
 for(const video of [true,false]){
  const tried=[];const result=await selectServiceGateway({video},gateways,{probe:async({gateway})=>{tried.push(gateway.id);return {ok:true};}});assert.deepEqual(tried,['vpn']);assert.equal(result.gatewayId,'vpn');
 }
});

import test from 'node:test';import assert from 'node:assert/strict';
import {diagnoseDnsIdentity,dnsIdentityAnswers} from '../server/dns-identity.js';
import {dnsIdentityProfile} from '../shared/dns-identity.js';
import {exportDiagnosticReport} from '../shared/diagnostic-report.js';
import {diagnosticSummary,diagnosticOverview} from '../shared/diagnostic-summary.js';
import {diagnoseDomains} from '../server/domain-diagnostics.js';
const id='12345678-private-gateway',endpoint={id,port:28000,secret:'never-export-this',tag:'p-12345678'},profiles=[{id,engine:'mihomo',enabled:true}],verified={state:'verified',sourcePort:45000,inboundPort:28000,connectionId:'private-dns-flow',chain:['p-12345678']};
const answer=value=>({state:'ok',rcode:0,localAddress:'127.0.0.1',localPort:45000,answers:[{name:'whoami.akamai.net',type:'A',value}]});
const options={id,profiles,endpoint,profile:'akamai',providers:['google','cloudflare'],allocatePort:async()=>45000,observe:async()=>({finish:async()=>structuredClone(verified)})};
test('identity uses exactly UDP/DoH per chosen resolver on one pinned gateway; copied identity proves nothing',async()=>{
 const calls=[];const report=await diagnoseDnsIdentity({...options,request:async(request,{signal})=>{calls.push(request);assert.ok(signal);return answer('203.0.113.1');}});
 assert.equal(report.outcome,'observed');assert.equal(calls.length,4);assert.ok(calls.every(row=>row.name==='whoami.akamai.net' && row.qtype===1 && row.proxy.secret===endpoint.secret));assert.deepEqual(calls.map(row=>row.transport),['udp','doh','udp','doh']);assert.ok(report.comparisons.every(row=>row.identityAnswerDiffers===false && row.cause===null && row.confidence==='undetermined'));assert.equal(report.independentControlGateway.reason,'not-tested');assert.ok(report.limitations.includes('identity-answer-can-be-copied'));assert.equal(report.limits.budgetSeconds,10);
 const safe=exportDiagnosticReport({dnsIdentity:report});assert.doesNotMatch(JSON.stringify(safe),/private-gateway|never-export-this|private-dns-flow|45000|28000/);assert.deepEqual(safe.dnsIdentity.attempts[0].recursiveEgress,['203.0.113.1']);
});
test('different recursive egress is only an observation; no independent control or known interception is claimed',async()=>{
 const report=await diagnoseDnsIdentity({...options,request:async row=>answer(row.transport==='udp'?'203.0.113.1':'203.0.113.2')});assert.ok(report.comparisons.every(row=>row.identityAnswerDiffers===true));assert.equal(report.diagnosis.cause,null);assert.equal(report.independentControlGateway.state,'unavailable');
 const card=diagnosticSummary({dnsIdentity:report})[0];assert.equal(card.state,'partial');assert.match(card.message,/interception is not proven/);const overview=diagnosticOverview({dnsIdentity:report,attempts:[{outcome:'ok',url:'https://example.com/',pathObservation:{state:'verified'}}]});assert.equal(overview.state,'ok');
});
test('unverified paths, errors, empty answers, NXDOMAIN, truncated DNS and missing observers cannot prove identity',async()=>{
 for(const raw of [{state:'failed',reason:'timeout'},answer('invalid'),{...answer('203.0.113.1'),rcode:3},{...answer('203.0.113.1'),truncated:true}]){const report=await diagnoseDnsIdentity({...options,request:async()=>raw});assert.equal(report.outcome,'unavailable');assert.ok(report.comparisons.every(row=>row.identityAnswerDiffers===null));}
 const mismatch=await diagnoseDnsIdentity({...options,observe:async()=>({finish:async()=>({state:'mismatch'})}),request:async()=>answer('203.0.113.1')});assert.equal(mismatch.outcome,'unavailable');
 let calls=0;const missing=await diagnoseDnsIdentity({...options,observe:null,request:async()=>{calls++;}});assert.equal(calls,0);assert.equal(missing.outcome,'unavailable');
 await assert.rejects(diagnoseDnsIdentity({...options,endpoint:null}),/listener/);assert.equal(dnsIdentityProfile(),null);assert.throws(()=>dnsIdentityProfile('https://untrusted.example'),/Invalid/);
});
test('configuration changes invalidate all evidence; caller cancellation drains workers without fallback',async()=>{
 let current=true;const changed=await diagnoseDnsIdentity({...options,isCurrent:()=>current,request:async()=>{current=false;return answer('203.0.113.1');}});assert.equal(changed.reason,'configuration-changed');assert.ok(changed.attempts.every(row=>row.state==='unavailable'));assert.ok(changed.path.configChanged);
 const controller=new AbortController();let started=0,active=0,finished=0;
 const pending=diagnoseDnsIdentity({...options,signal:controller.signal,request:(_,{signal})=>new Promise((resolve,reject)=>{started++;active++;signal.addEventListener('abort',()=>{active--;finished++;reject(Error('Aborted fixture'));},{once:true});})});
 while(started<4)await new Promise(resolve=>setTimeout(resolve,1));controller.abort();await assert.rejects(pending);assert.equal(active,0);assert.equal(finished,4);assert.equal(started,4);
});
test('identity runs once per diagnosis only after explicit opt-in, with progress, and skips a dead proxy',async()=>{
 let calls=0;const services={prepare:async()=>{},identity:()=>({state:'unavailable'}),gateway:async()=>({attempts:[]}),dnsIdentity:async()=>{calls++;return {outcome:'observed'};},endpoint:async()=>({state:'failed',complete:true}),endpointDetailed:async()=>({state:'failed',complete:true})};
 const base={domains:['example.com','test.example'],profile:{engine:'direct'},local:true,services};await diagnoseDomains({...base,checks:{}});assert.equal(calls,0);
 const report=await diagnoseDomains({...base,checks:{dnsIdentity:true}});assert.equal(calls,1);assert.equal(report.progress.steps.filter(row=>row.kind==='dns-identity').length,1);assert.equal(report.progress.steps.find(row=>row.kind==='dns-identity').outcome,'ok');
 await diagnoseDomains({...base,local:false,profile:{engine:'mihomo'},checks:{endpoint:true,dnsIdentity:true}});assert.equal(calls,1);
});
test('the ten-second identity budget aborts all active requests with no direct retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let started=0,active=0;
 const pending=diagnoseDnsIdentity({...options,request:(_,{signal})=>new Promise((resolve,reject)=>{started++;active++;signal.addEventListener('abort',()=>{active--;reject(Error('Fixture timeout'));},{once:true});})});
 while(started<4)await new Promise(resolve=>setImmediate(resolve));t.mock.timers.tick(10000);const report=await pending;assert.equal(report.reason,'budget-exhausted');assert.equal(report.outcome,'unavailable');assert.equal(active,0);assert.equal(started,4);
});
test('identity finding messages and explicit profile controls are translated in every supported locale',async()=>{
 const {readFileSync}=await import('node:fs');const messages=new Set(['DNS responder observation','Observe DNS responder','Off']);
 for(const [outcome,comparisons] of [['unavailable',[]],['observed',[{state:'observed',identityAnswerDiffers:true}]],['observed',[{state:'observed',identityAnswerDiffers:false}]],['partial',[{state:'observed',identityAnswerDiffers:false}]]])for(const card of diagnosticSummary({dnsIdentity:{outcome,comparisons}}))for(const key of ['title','message','description','next','statusMessage'])if(card[key])messages.add(card[key]);
 for(const locale of ['en','ru','zh-CN']){const dict=JSON.parse(readFileSync(new URL('../web/src/locales/'+locale+'.json',import.meta.url)));for(const text of messages)assert.ok(dict[text],locale+': '+text);}
});

test('identity addresses belong to the requested name or its CNAME, never unrelated answer records',()=>{
 const domain='whoami.akamai.net';assert.deepEqual(dnsIdentityAnswers([{name:'unrelated.test',type:'A',value:'203.0.113.1'}],domain),[]);
 assert.deepEqual(dnsIdentityAnswers([{name:domain,type:'CNAME',value:'alias.test'},{name:'alias.test',type:'A',value:'203.0.113.2'}],domain),['203.0.113.2']);
 assert.deepEqual(dnsIdentityAnswers(Array.from({length:17},(_,i)=>({name:domain,type:'A',value:'203.0.113.'+(i+1)})),domain),[]);
});

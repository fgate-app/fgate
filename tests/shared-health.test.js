import test from 'node:test';import assert from 'node:assert/strict';import {parse} from 'yaml';
import {buildMihomoConfig} from '../server/mihomo.js';import {defaultDnsSettings} from '../server/dns-resolvers.js';import {SharedGatewayHealth} from '../server/shared-health.js';import {createHttpHealth} from '../server/http-health.js';
const profiles=[{id:'gateway1',engine:'mihomo',enabled:true},{id:'gateway2',engine:'mihomo',gatewayId:'gateway1',enabled:true},{id:'direct01',engine:'direct',enabled:true}],configs=profiles.slice(0,2).map(p=>({profile_id:p.id,engine:'mihomo',config:JSON.stringify({type:'http',server:'192.0.2.1',port:443})}));
test('managed config shares exact gateway objects across native pools, aliases and wrapping',()=>{
 let plan;const cfg=parse(buildMihomoConfig(defaultDnsSettings,{sharedHealth:true,onSharedHealth:p=>plan=p},{profiles,configs,devices:[],groups:[],connectionGroups:[{id:'one',members:['gateway1','gateway2']},{id:'two',members:['gateway1']},{id:'geo',kind:'region',members:[],resolvedMembers:['gateway1'],regionSettings:{locations:['country:US'],fallbackId:'direct01'}},{id:'parent',members:['geo','gateway2']}]}));
 assert.equal(cfg.profile['store-selected'],false);assert.equal(Object.keys(cfg['proxy-providers']).length,3);assert.equal(cfg.proxies,undefined);const groups=new Map(cfg['proxy-groups'].map(g=>[g.name,g]));
 for(const name of ['p-gateway1','p-gateway1-grp'])assert.deepEqual(groups.get(name).use,['fg-health-gateway1']);
 assert.equal(cfg['proxy-providers']['fg-health-gateway2'].payload[0]['dialer-proxy'],'p-gateway1');
 assert.deepEqual(groups.get('fg-pool-cg-one').use,['fg-health-gateway1','fg-health-gateway2']);assert.deepEqual(groups.get('fg-pool-cg-two').use,['fg-health-gateway1']);
 for(const group of groups.values())if(group.type!=='select'){assert.ok(group.use?.length);assert.equal(group.proxies,undefined);assert.equal(group.interval,0);}
 for(const group of groups.values())if(group.use)assert.equal(group['empty-fallback'],'REJECT');
 assert.equal(groups.get('cg-parent').type,'select');assert.ok(plan.groups.some(g=>g.name==='cg-geo-choice' && g.kind==='fallback'));assert.ok(!plan.groups.some(g=>g.name==='cg-geo'),'country guardian remains outside health selection');
 assert.deepEqual(groups.get('cg-geo').proxies,['cg-geo-choice','REJECT']);assert.ok(plan.entries.every(e=>e.key.length===64));
});
test('shared snapshot coalesces readers, invalidates config/chain and expires stale evidence',async()=>{
 let time=1000,key='current',requests=0;const url='https://control.example/',entry={id:'a',tag:'p-a-grp',provider:'a',key,url,interval:1000,timeout:100};
 const native={providers:{a:{proxies:[{name:entry.tag,extra:{[url]:{alive:true,history:[{time:new Date(time).toISOString(),delay:20}]}}}]}}};
 const shared=new SharedGatewayHealth(async path=>{requests++;return path==='/proxies'?{proxies:{}}:native;},{now:()=>time,pollMs:10,isCurrent:e=>e.key===key});
 shared.configure({entries:[entry]});const [a,b]=await Promise.all([shared.primary({id:'a'}),shared.primary({id:'a'})]);assert.equal(a.delay,20);assert.equal(b.delay,20);assert.equal(requests,2);
 key='changed';assert.equal((await shared.primary({id:'a'})).state,'checking');key='current';time+=1200;assert.equal((await shared.primary({id:'a'})).state,'checking');shared.stop();
});
test('aggregate groups choose cached native pools, reserve priority and never reopen the country guardian',async()=>{
 const url='https://control.example/',entries=['a','b','direct'].map(id=>({id,tag:id,provider:id,url,interval:60000,timeout:5000}));let time=1000,sampleTime=1000,delays={a:20,b:40,direct:1},geo='choice',writes=[];
 const proxies={pool:{now:'a'},other:{now:'b'},geo:{now:geo},primary:{now:'REJECT'},choice:{now:'REJECT'},parent:{now:'REJECT'}};
 const shared=new SharedGatewayHealth(async(path,options)=>{
  if(options?.method==='PUT'){const name=decodeURIComponent(path.split('/').at(-1));assert.ok(['primary','choice','parent'].includes(name));writes.push([name,options.body.name]);proxies[name].now=options.body.name;return;}
  if(path==='/proxies')return {proxies};
  return {providers:Object.fromEntries(entries.map(e=>[e.id,{proxies:[{name:e.tag,extra:{[url]:{alive:delays[e.id]>0,history:[{time:new Date(sampleTime).toISOString(),delay:delays[e.id]}]}}}]}]))};
 },{now:()=>time,pollMs:1});
 shared.configure({entries,groups:[{name:'primary',kind:'fallback',choices:['pool']},{name:'choice',kind:'fallback',choices:['primary','direct']},{name:'parent',kind:'fastest',choices:['geo','other'],tolerance:5}]});shared.closed=false;
 await shared.synchronize();assert.deepEqual(writes,[['primary','pool'],['choice','primary'],['parent','geo']]);
 time+=10;sampleTime=time;writes=[];delays.a=0;await shared.synchronize();assert.equal(proxies.choice.now,'direct');assert.equal(proxies.parent.now,'geo');assert.ok(!writes.some(([name])=>name==='geo'));
 time+=10;sampleTime=time;proxies.geo.now='REJECT';await shared.synchronize();assert.equal(proxies.parent.now,'other');
 time+=70000;await shared.synchronize();assert.equal(proxies.primary.now,'REJECT');assert.equal(proxies.choice.now,'REJECT');shared.stop();
});
test('HTTP health reuses native primary and keeps alternate requests scoped to the same provider',async()=>{
 let time=1000,delay=12,calls=0;const primary=()=>Promise.resolve({state:delay?'ok':'error',delay,time,expiresAt:time+60000,requestPath:'/providers/proxies/shared/a/healthcheck'});
 const health=createHttpHealth(async path=>{calls++;assert.ok(path.startsWith('/providers/proxies/shared/a/healthcheck?'));return {delay:30};},{now:()=>time,sharedSource:primary,fingerprint:()=> 'unchanged'});
 try{
  await health.start([{id:'a'}]);await health.start([{id:'a'}]);assert.equal(calls,0);assert.equal(health.get({id:'a'}).ping,12);
  time+=60001;delay=0;await health.start([{id:'a'}]);assert.equal(calls,1);assert.equal(health.get({id:'a'}).ping,30);await health.start([{id:'a'}]);assert.equal(calls,1);
 }finally{health.stop();}
});
test('queued health selection cannot write after a configuration change or stop',async()=>{
 let release,writes=0;const gate=new Promise(r=>release=r),shared=new SharedGatewayHealth(async()=>{writes++;return {proxies:{}};},{serialize:async fn=>{await gate;return fn();}});shared.configure({entries:[],groups:[]});shared.closed=false;const task=shared.synchronize();shared.configure({entries:[],groups:[]});release();await task;assert.equal(writes,0);shared.stop();
});

test('a synchronous source failure clears healthy status and cannot kill background health checks',async()=>{
 let broken=false;const health=createHttpHealth(async()=>{throw Error('Unexpected public request');},{fingerprint:()=> 'same',sharedSource:()=>{if(broken)throw Error('Registry not ready');return {state:'ok',delay:10,time:Date.now(),expiresAt:Date.now()+60000};}});
 try{await health.start([{id:'a'}]);assert.equal(health.get({id:'a'}).httpStatus,'ok');broken=true;await health.start([{id:'a'}]);assert.equal(health.get({id:'a'}).httpStatus,'checking');broken=false;await health.start([{id:'a'}]);assert.equal(health.get({id:'a'}).httpStatus,'ok');}finally{health.stop();}
});

test('a failed or reconnecting bridge overrides an otherwise fresh native success',async()=>{
 let state='ready';const url='https://control.example/',entry={id:'a',tag:'a',provider:'a',url,interval:60000,timeout:5000};
 const shared=new SharedGatewayHealth(async path=>path==='/proxies'?{proxies:{}}:{providers:{a:{proxies:[{name:'a',extra:{[url]:{alive:true,history:[{time:new Date().toISOString(),delay:10}]}}}]}}},{transportState:()=>state});shared.configure({entries:[entry]});
 assert.equal((await shared.primary({id:'a'})).state,'ok');state='connecting';assert.equal((await shared.primary({id:'a'})).state,'checking');state='failed';assert.equal((await shared.primary({id:'a'})).state,'error');shared.stop();
});

test('blocked canonical endpoint reuses alternate evidence without killing a working group',async()=>{
 let time=1000,alt=null;const url='https://control.example/',entries=['a','direct'].map(id=>({id,tag:id,provider:id,url,local:id==='direct',interval:60000,timeout:5000}));const proxies={pool:{now:'a'},group:{now:'REJECT'},reserve:{now:'REJECT'}};
 const shared=new SharedGatewayHealth(async(path,options)=>{if(options?.method==='PUT'){proxies[path.split('/').at(-1)].now=options.body.name;return;}if(path==='/proxies')return {proxies};return {providers:Object.fromEntries(entries.map(e=>[e.id,{proxies:[{name:e.tag,extra:{[url]:{alive:e.id!=='a',history:[{time:new Date(time).toISOString(),delay:e.id==='a'?0:5}]}}}]}]))};},{now:()=>time,pollMs:1,alternateMetric:e=>e.id==='a'?alt:null});
 shared.configure({entries,groups:[{name:'group',kind:'native',pool:'pool',nativeType:'url-test',choices:['pool','a'],tolerance:30},{name:'reserve',kind:'fallback',choices:['group','direct']}]});shared.closed=false;
 await shared.synchronize();assert.equal(proxies.group.now,'REJECT');assert.equal(proxies.reserve.now,'REJECT','unknown primary does not permit Direct');
 alt={httpStatus:'ok',ping:25,measuredAt:new Date(time).toISOString()};await shared.synchronize();assert.equal(proxies.group.now,'a');assert.equal(proxies.reserve.now,'group');
 alt={httpStatus:'error',ping:null,measuredAt:new Date(time).toISOString()};await shared.synchronize();assert.equal(proxies.reserve.now,'direct');shared.stop();
});

test('current shared results supersede stale UI success without waiting for alternate workers',async()=>{
 let current={state:'ok',delay:10,time:1000,expiresAt:61000,url:'https://control.example/'};
 const health=createHttpHealth(async()=>{throw Error('Unexpected public request');},{fingerprint:()=> 'same',sharedSource:async()=>current,sharedCurrent:()=>current});
 try{await health.start([{id:'a'}]);assert.equal(health.get({id:'a'}).ping,10);current={...current,state:'error',delay:0,time:2000};assert.equal(health.get({id:'a'}).httpStatus,'checking');current={...current,state:'ok',delay:20,time:3000};assert.equal(health.get({id:'a'}).ping,20);}finally{health.stop();}
});
test('supplementary requests coalesce and cache success/failure within the same native round',async()=>{
 let calls=0,release,time=1000;const shared=new SharedGatewayHealth(()=>{calls++;return new Promise(r=>release=r);},{now:()=>time});shared.configure({entries:[{id:'a',tag:'a',provider:'a',key:'config-a',interval:60000,timeout:5000}]});
 const primary={time,expiresAt:61000},a=shared.supplement({id:'a'},primary,'https://other.example/',1000),b=shared.supplement({id:'a'},primary,'https://other.example/',1000);assert.equal(calls,1);release({delay:15});assert.deepEqual(await a,await b);await shared.supplement({id:'a'},primary,'https://other.example/',1000);assert.equal(calls,1);
 time+=60001;const next=shared.supplement({id:'a'},{time,expiresAt:time+60000},'https://other.example/',1000);assert.equal(calls,2);release({delay:18});await next;shared.stop();
});

test('a history for another URL cannot impersonate the canonical health result',async()=>{
 const entry={id:'a',tag:'a',provider:'a',url:'https://canonical.example/',interval:60000,timeout:5000},record={time:new Date().toISOString(),delay:15};
 const shared=new SharedGatewayHealth(async path=>path==='/proxies'?{proxies:{}}:{providers:{a:{proxies:[{name:'a',history:[record],extra:{'https://other.example/':{alive:true,history:[record]}}}]}}});shared.configure({entries:[entry]});assert.equal((await shared.primary({id:'a'})).state,'checking');shared.stop();
});

test('failed supplementary result is reused until configuration changes',async()=>{
 let calls=0;const shared=new SharedGatewayHealth(async()=>{calls++;throw Error('Owned fixture unavailable');});const entry={id:'a',tag:'a',provider:'a',key:'one',interval:60000,timeout:5000},primary={time:Date.now(),expiresAt:Date.now()+60000};shared.configure({entries:[entry]});
 for(let i=0;i<2;i++)await assert.rejects(shared.supplement({id:'a'},primary,'https://other.example/',1000));assert.equal(calls,1);shared.configure({entries:[{...entry,key:'two'}]});await assert.rejects(shared.supplement({id:'a'},primary,'https://other.example/',1000));assert.equal(calls,2);shared.stop();
});
test('unchanged reapply joins the same in-flight supplementary request',async()=>{
 let calls=0,release;const shared=new SharedGatewayHealth(()=>{calls++;return new Promise(r=>release=r);});shared.configure({entries:[{id:'a',tag:'a',provider:'a',key:'one',interval:60000,timeout:5000}]});
 const primary={state:'error',time:Date.now(),expiresAt:Date.now()+60000},health=createHttpHealth(async()=>{throw Error('Unexpected public request');},{urls:['https://canonical.example/','https://other.example/'],fingerprint:()=> 'one',sharedSource:async()=>primary,sharedRequest:(p,v,u,t)=>shared.supplement(p,v,u,t)});
 try{const first=health.start([{id:'a'}]);await new Promise(r=>setImmediate(r));const second=health.start([{id:'a'}]);await new Promise(r=>setImmediate(r));assert.equal(calls,1);release({delay:18});await Promise.all([first,second]);assert.equal(health.get({id:'a'}).httpStatus,'ok');assert.equal(health.get({id:'a'}).httpHistory.length,1);}finally{release?.({delay:18});health.stop();shared.stop();}
});

test('shared nested groups are evaluated once per selection round',async()=>{
 let reads=0;
 const leaf={state:'ok',delay:10,time:1000};
 const proxies={leaf:{now:'gateway'}};
 const groups=[];
 for(let i=0;i<12;i++){
  const choices=i?['left'+(i-1),'right'+(i-1)]:['leaf'];
  for(const side of ['left','right']){const name=side+i;groups.push({name,kind:'fastest',choices,tolerance:0});proxies[name]={now:choices[0]};}
 }
 const shared=new SharedGatewayHealth(async path=>path==='/proxies'?{proxies}:{providers:{}});
 shared.configure({entries:[{id:'gateway',tag:'gateway'}],groups});shared.closed=false;
 shared.metric=()=>{reads++;return leaf;};
 await shared.synchronize();shared.stop();
 assert.ok(reads<=2,`Expected shared leaf evaluation, received ${reads} evaluations`);
});

test('selection memo separates canonical and alternate evidence and expires each round',async()=>{
 let available=true,primaryReads=0,alternateReads=0;
 const proxies={pool:{now:'gateway'},native:{now:'REJECT'},parent:{now:'REJECT'}};
 const shared=new SharedGatewayHealth(async(path,options)=>{
  if(options?.method==='PUT'){proxies[path.split('/').at(-1)].now=options.body.name;return;}
  return path==='/proxies'?{proxies}:{providers:{}};
 });
 shared.configure({entries:[{id:'gateway',tag:'gateway'}],groups:[
  {name:'native',kind:'native',pool:'pool',nativeType:'url-test',choices:['pool','gateway'],tolerance:0},
  {name:'parent',kind:'fastest',choices:['native','gateway'],tolerance:0},
 ]});shared.closed=false;
 shared.metric=()=>{primaryReads++;return {state:'error'};};
 shared.overall=()=>{alternateReads++;return {state:available?'ok':'error',delay:10};};
 try{
  await shared.synchronize();assert.equal(proxies.native.now,'gateway');assert.equal(proxies.parent.now,'native');
  assert.equal(primaryReads,1);assert.equal(alternateReads,1);
  available=false;await shared.synchronize();assert.equal(proxies.native.now,'REJECT');assert.equal(proxies.parent.now,'REJECT');
  assert.equal(primaryReads,2);assert.equal(alternateReads,2);
 }finally{shared.stop();}
});

test('a malformed selection cycle remains closed without recursive overflow',async()=>{
 const proxies={a:{now:'REJECT'},b:{now:'REJECT'}};
 const shared=new SharedGatewayHealth(async path=>path==='/proxies'?{proxies}:{providers:{}});
 shared.configure({groups:[{name:'a',kind:'fallback',choices:['b']},{name:'b',kind:'fallback',choices:['a']}]});shared.closed=false;
 try{await shared.synchronize();assert.equal(proxies.a.now,'REJECT');assert.equal(proxies.b.now,'REJECT');}finally{shared.stop();}
});

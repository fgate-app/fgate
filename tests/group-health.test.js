import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parse} from 'yaml';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
import {groupHealthDefaults,normalizeGroupHealth,readGroupHealth} from '../shared/group-health.js';
import {GroupHealthChecks,groupProbeUrl} from '../server/group-health-checks.js';
import {SharedGatewayHealth} from '../server/shared-health.js';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const custom={url:'https://control.example/check?test=1',interval:15,timeout:1000,tolerance:150};
const fixture=async work=>{const dir=mkdtempSync(join(tmpdir(),'fg-group-health-')),store=new Store(':memory:');try{await work(store,dir);}finally{store.close();rmSync(dir,{recursive:true,force:true});}};
test('health fields have safe old-data defaults and strict URL, numeric and timeout bounds',()=>{
 assert.deepEqual(normalizeGroupHealth(),groupHealthDefaults);for(const value of [undefined,null,'broken','[]'])assert.deepEqual(readGroupHealth(value),groupHealthDefaults);
 for(const value of [{url:'file:///etc/passwd'},{url:'http://user:pass@example.com/'},{url:'https://example.com/#fragment'},{url:'https://example.com/\n'},{url:'x'},{url:3},{interval:0},{interval:'60'},{timeout:1},{timeout:30001},{interval:10,timeout:11000},{tolerance:-1},{tolerance:5001},{file:'rules'}])assert.throws(()=>normalizeGroupHealth(value));
 assert.equal(normalizeGroupHealth({...custom,tolerance:0}).tolerance,0);assert.notEqual(groupProbeUrl(custom),groupProbeUrl({...custom,timeout:2000}));assert.equal(new URL(groupProbeUrl(custom)).pathname,'/check');
});
test('health settings persist and restore independently per group; old backups default and invalid values are rejected',()=>fixture(async(store,dir)=>{
 await new Auth(store.db).create({username:'admin',password:'Group health fixture'},true);const a=store.importProfile({value:'socks5://192.0.2.1:1080'}),one=store.saveConnectionGroup(null,{name:'one',members:[a.id],health:custom}),two=store.saveConnectionGroup(null,{name:'two',members:[a.id]});
 assert.deepEqual(store.connectionGroups().find(g=>g.id===one.id).health,custom);assert.deepEqual(store.connectionGroups().find(g=>g.id===two.id).health,groupHealthDefaults);
 const backups=new ConfigurationBackups(store,{stateDir:dir}),snapshot=backups.capture();store.saveConnectionGroup(one.id,{health:groupHealthDefaults});backups.apply(backups.validate(snapshot));assert.deepEqual(store.connectionGroups().find(g=>g.id===one.id).health,custom);
 const invalid=structuredClone(snapshot);invalid.tables.connection_groups[0].health_settings='{"timeout":-1}';assert.throws(()=>backups.validate(invalid));
 const old=structuredClone(snapshot);for(const row of old.tables.connection_groups)delete row.health_settings;backups.apply(backups.validate(old));assert.deepEqual(store.connectionGroups().find(g=>g.id===one.id).health,groupHealthDefaults);
}));
test('standalone settings reach the right native group; managed checks keep canonical providers and other groups unchanged',()=>fixture(async store=>{
 const p=store.importProfile({value:'socks5://192.0.2.1:1080'}),g=store.saveConnectionGroup(null,{name:'custom',members:[p.id],health:custom}),d=store.saveConnectionGroup(null,{name:'default',members:[p.id]});
 const routes={profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all(),groups:[],devices:[],connectionGroups:store.connectionGroups()};
 const standalone=parse(buildMihomoConfig(defaultDnsSettings,{},routes)),row=standalone['proxy-groups'].find(row=>row.name==='cg-'+g.id);for(const key of ['url','interval','timeout','tolerance'])assert.equal(row[key],custom[key]);
 let plan;const managed=parse(buildMihomoConfig(defaultDnsSettings,{sharedHealth:true,onSharedHealth:value=>plan=value},routes));const entry=plan.entries.find(e=>e.id===p.id);assert.equal(entry.url,groupHealthDefaults.url);assert.equal(entry.interval,60000);assert.equal(entry.timeout,5000);assert.equal(managed['proxy-providers'][entry.provider]['health-check'].url,groupHealthDefaults.url);assert.deepEqual(plan.groups.find(row=>row.name==='cg-'+g.id).check,{...custom,groupId:g.id,output:true});assert.equal(plan.groups.find(row=>row.name==='cg-'+d.id).check,undefined);for(const mode of ['fallback','select','load-balance']){store.saveConnectionGroup(g.id,{selection:{mode,selectedId:p.id}});routes.connectionGroups=store.connectionGroups();const config=parse(buildMihomoConfig(defaultDnsSettings,{sharedHealth:true},routes));if(mode==='load-balance'){const pool=config['proxy-groups'].find(row=>row.name==='fg-pool-cg-'+g.id);assert.equal(pool.use.length,1);assert.equal(pool.proxies,undefined);assert.equal(pool.url,groupHealthDefaults.url);}}
}));
test('scoped checks coalesce by path URL and timeout across intervals, reset after reconfiguration, expire and never reuse another timeout',async()=>{
 let now=0,calls=0;const checks=new GroupHealthChecks(async()=>{calls++;return {delay:12};},{now:()=>now});
 const observe=(settings=custom)=>checks.observe('p',settings,{key:'config',path:'/fixture'});
 assert.equal(observe().state,'checking');observe({...custom,interval:30});await flush();assert.equal(calls,1);assert.equal(observe().state,'ok');now=14000;assert.equal(observe().state,'ok');assert.equal(calls,1);now=15000;observe();await flush();assert.equal(calls,2);observe({...custom,timeout:2000});await flush();assert.equal(calls,3);checks.reset();assert.equal(observe().state,'checking');await flush();assert.equal(calls,4);checks.stop();
});
test('scoped checks bound concurrency, cancel in-flight work and ignore late completions',async()=>{
 let started=0,aborted=0;const releases=[];const checks=new GroupHealthChecks((_path,{signal})=>new Promise(resolve=>{started++;releases.push(resolve);signal.addEventListener('abort',()=>aborted++);}),{concurrency:2,capacity:4});
 for(let i=0;i<8;i++)checks.observe('p'+i,custom,{key:'config',path:'/fixture'});await flush();assert.equal(started,2);assert.equal(checks.records.size,4);checks.reset();assert.equal(aborted,2);for(const release of releases)release({delay:3});await flush();assert.equal(checks.records.size,0);assert.equal(checks.running,0);checks.stop();
});
test('group policy uses its scoped result without changing ordinary proxy health or default group selection',async()=>{
 const entry={id:'a',tag:'a',provider:'a',url:groupHealthDefaults.url,interval:60000,timeout:5000,key:'a'};const proxies={g:{now:'REJECT'},ordinary:{now:'REJECT'},pool:{now:'a'}},paths=[];let failure=true,now=Date.now();
 const health=new SharedGatewayHealth(async(path,options)=>{if(options?.method==='PUT'){proxies[path.split('/').at(-1)].now=options.body.name;return {};}
  if(path.includes('/delay?')){paths.push(path);if(failure)throw Error('Control reset');return {delay:10};}
  if(path==='/proxies')return {proxies};return {providers:{a:{proxies:[{name:'a',extra:{[entry.url]:{alive:true,history:[{time:new Date(now).toISOString(),delay:20}]}}}]}}};},{now:()=>now});
 health.configure({entries:[entry],groups:[{name:'g',kind:'fastest',choices:['a'],check:{...custom,groupId:'g',output:true}},{name:'ordinary',kind:'native',pool:'pool',nativeType:'url-test',choices:['pool','a']}]});health.closed=false;
 await health.synchronize();await flush();await health.synchronize();assert.equal(proxies.g.now,'REJECT');assert.equal(health.checkStatus('g').reason,'control-request-failed');assert.equal(proxies.ordinary.now,'pool');assert.equal(health.current({id:'a'}).state,'ok');assert.ok(paths[0].includes(encodeURIComponent(groupProbeUrl(custom))));assert.ok(paths[0].includes('timeout=1000'));
 failure=false;now+=15000;health.cached=null;await health.synchronize();await flush();await health.synchronize();assert.equal(proxies.g.now,'a');assert.equal(health.checkStatus('g').state,'ok');health.stop();
});
test('scoped fastest tolerance keeps a close current gateway and switches when the difference exceeds its own limit',async()=>{
 let now=Date.now(),aDelay=100;const proxies={g:{now:'b'}},entries=['a','b'].map(id=>({id,tag:id,provider:id,url:groupHealthDefaults.url,interval:60000,timeout:5000,key:id}));
 const health=new SharedGatewayHealth(async(path,options)=>{if(options?.method==='PUT'){proxies.g.now=options.body.name;return {};}
  if(path.includes('/delay?'))return {delay:path.startsWith('/proxies/a/')?aDelay:130};if(path==='/proxies')return {proxies};return {providers:Object.fromEntries(entries.map(e=>[e.id,{proxies:[{name:e.tag}]}]))};},{now:()=>now});
 health.configure({entries,groups:[{name:'g',kind:'fastest',choices:['a','b'],tolerance:50,check:{...custom,groupId:'g',output:true}}]});health.closed=false;await health.synchronize();await flush();proxies.g.now='b';await health.synchronize();assert.equal(proxies.g.now,'b');aDelay=20;now+=15000;health.cached=null;await health.synchronize();await flush();await health.synchronize();assert.equal(proxies.g.now,'a');health.stop();
});
test('group-specific telemetry remains independent from the ordinary gateway health view',async()=>{
 const {MihomoSupervisor}=await import('../server/mihomo.js');const result={available:true,profiles:{p:{available:true,httpStatus:'error'}},groups:{g:{balanced:true,memberIds:['p']}}};const check={state:'ok',activeIds:['p'],url:custom.url,delay:0,measuredAt:new Date().toISOString(),history:[]};
 const supervisor={state:'running',collectTelemetry:async()=>result,_routes:{configs:[]},gatewayLocations:{prune:()=>{},get:()=>({})},diagnosticLocationResults:new Map(),httpHealth:{get:()=>({httpStatus:'error'})},collectUdpTelemetry:()=>({status:'unmeasured'}),sharedHealth:{checkStatus:()=>check}};
 const value=await MihomoSupervisor.prototype.telemetry.call(supervisor,[{id:'p',engine:'socks5',enabled:true}],[{id:'g'}]);assert.equal(value.profiles.p.httpStatus,'error');assert.equal(value.groups.g.httpStatus,'ok');assert.deepEqual(value.groups.g.activeIds,['p']);assert.equal(value.groups.g.controlCheck.url,custom.url);assert.equal(value.groups.g.ping,null);
});

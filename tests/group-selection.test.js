import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parse} from 'yaml';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {normalizeGroupSelection,readGroupSelection} from '../shared/group-selection.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
import {SharedGatewayHealth} from '../server/shared-health.js';
import {createTelemetryCollector} from '../server/proxy-telemetry.js';
const setup=()=>{const store=new Store(':memory:'),a=store.importProfile({value:'socks5://192.0.2.1:1080#A'}),b=store.importProfile({value:'socks5://192.0.2.2:1080#B'});return {store,a,b};};
const build=(store,options={})=>parse(buildMihomoConfig(defaultDnsSettings,options,{profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all(),groups:[],devices:[],connectionGroups:store.connectionGroups()}));
test('group selection normalizes old data, validates settings and preserves saved manual choice across reopening',()=>{
 const {store,a,b}=setup();try{
  const group=store.saveConnectionGroup(null,{name:'Pool',members:[a.id,b.id]});assert.equal(group.selection.mode,'url-test');
  for(const selection of [{mode:'relay'},{strategy:'random'},{mode:'select',selectedId:4},{file:'private'},{mode:'select',selectedId:'missing'}])assert.throws(()=>store.saveConnectionGroup(group.id,{selection}));
  store.saveConnectionGroup(group.id,{selection:{mode:'select',selectedId:b.id}});assert.equal(store.connectionGroups().find(g=>g.id===group.id).selection.selectedId,b.id);
  assert.deepEqual(build(store)['proxy-groups'].find(g=>g.name==='cg-'+group.id).proxies,['p-'+b.id.slice(0,8)+'-grp']);store.saveConnectionGroup(group.id,{enabled:false});assert.equal(store.connectionGroups().find(g=>g.id===group.id).selection.selectedId,b.id);store.saveConnectionGroup(group.id,{enabled:true});
  assert.throws(()=>store.saveConnectionGroup('builtin-auto',{selection:{mode:'select',selectedId:group.id}}));store.saveConnectionGroup('builtin-auto',{selection:{mode:'select',selectedId:a.id}});assert.throws(()=>store.removeProfile(a.id),/group/);
  store.db.prepare('UPDATE connection_groups SET selection_settings=? WHERE id=?').run('{broken',group.id);assert.equal(store.connectionGroups().find(g=>g.id===group.id).selection.mode,'url-test');
  for(const value of [undefined,null,'broken',[]])assert.equal(readGroupSelection(value).mode,'url-test');assert.equal(normalizeGroupSelection({mode:'fallback',selectedId:a.id}).selectedId,null);
 }finally{store.close();}
});
test('all selection modes generate native groups and preserve explicit local reserves, disabled members and nested policies',()=>{
 const {store,a,b}=setup();try{
  const direct=store.profiles().find(p=>p.engine==='direct'),child=store.saveConnectionGroup(null,{name:'child',members:[a.id,b.id],selection:{mode:'select',selectedId:b.id}}),parent=store.saveConnectionGroup(null,{name:'parent',members:[child.id]});
  assert.deepEqual(build(store)['proxy-groups'].find(g=>g.name==='cg-'+parent.id).proxies,['cg-'+child.id]);assert.throws(()=>store.saveConnectionGroup(child.id,{members:[parent.id]}),/cycles/);
  for(const mode of ['url-test','fallback','select','load-balance'])for(const strategy of ['round-robin','consistent-hashing','sticky-sessions']){
   const group=store.saveConnectionGroup(null,{name:mode,members:[b.id,a.id,direct.id],selection:{mode,strategy,selectedId:a.id}}),config=build(store),top=config['proxy-groups'].find(g=>g.name==='cg-'+group.id),pool=config['proxy-groups'].find(g=>g.name==='cg-'+group.id+'-proxies');assert.equal(top.type,'fallback');assert.deepEqual(top.proxies,['cg-'+group.id+'-proxies','DIRECT']);assert.equal(pool.type,mode);assert.ok(!pool.proxies.includes('DIRECT'));if(mode==='select')assert.deepEqual(pool.proxies,['p-'+a.id.slice(0,8)+'-grp']);if(mode==='load-balance')assert.equal(pool.strategy,strategy);
  }
  const local=store.saveConnectionGroup(null,{name:'local',members:[direct.id],selection:{mode:'fallback'}}),mixed=store.saveConnectionGroup(null,{name:'mixed',members:[local.id,a.id]});assert.deepEqual(build(store)['proxy-groups'].find(g=>g.name==='cg-'+mixed.id).proxies,['cg-'+mixed.id+'-proxies','cg-'+local.id]);
  const chosenChild=store.saveConnectionGroup(null,{name:'chosen-child',members:[child.id],selection:{mode:'select',selectedId:child.id}});store.saveConnectionGroup(child.id,{selection:{mode:'url-test'}});assert.deepEqual(build(store)['proxy-groups'].find(g=>g.name==='cg-'+chosenChild.id).proxies,['cg-'+child.id]);store.saveConnectionGroup(child.id,{selection:{mode:'select',selectedId:b.id}});
  store.updateProfile(b.id,{enabled:false});assert.deepEqual(build(store)['proxy-groups'].find(g=>g.name==='cg-'+child.id).proxies,['REJECT']);
 }finally{store.close();}
});
test('managed load balancing shares provider checks and gates its native pool without choosing one fastest member',async()=>{
 const {store,a,b}=setup();let health;try{
  const group=store.saveConnectionGroup(null,{name:'balance',members:[a.id,b.id],selection:{mode:'load-balance',strategy:'round-robin'}}),config=build(store,{sharedHealth:true,onSharedHealth:plan=>health=plan}),tag='cg-'+group.id,pool=config['proxy-groups'].find(g=>g.name==='fg-pool-'+tag);
  assert.equal(pool.type,'load-balance');assert.equal(pool.interval,0);assert.equal(pool.use.length,2);assert.equal(pool.proxies,undefined);assert.equal(pool.strategy,'round-robin');assert.deepEqual(config['proxy-groups'].find(g=>g.name===tag).proxies,['REJECT',pool.name,'p-'+a.id.slice(0,8)+'-grp','p-'+b.id.slice(0,8)+'-grp']);
  const plan=health.groups.find(g=>g.name===tag);assert.equal(plan.kind,'balance');let alive=true;const proxies={[tag]:{now:'REJECT'}},put=[];
  const worker=new SharedGatewayHealth(async(path,options)=>{if(options?.method==='PUT'){put.push(options.body.name);proxies[tag].now=options.body.name;return {};}
   if(path==='/proxies')return {proxies};return {providers:Object.fromEntries(health.entries.map(e=>[e.provider,{proxies:[{name:e.tag,extra:{[e.url]:{alive,history:[{time:new Date().toISOString(),delay:alive?20:0}]}}}]}]))};});worker.configure(health);worker.closed=false;await worker.synchronize();assert.equal(put.at(-1),plan.pool);alive=false;worker.cached=null;await worker.synchronize();assert.equal(put.at(-1),'REJECT');worker.stop();
 }finally{store.close();}
});
test('selection settings survive portable backup, validate invalid references and restore legacy defaults',async()=>{
 const {store,a,b}=setup(),directory=mkdtempSync(join(tmpdir(),'fg-group-selection-'));try{
  await new Auth(store.db).create({username:'admin',password:'Group fixture password'},true);const backups=new ConfigurationBackups(store,{stateDir:directory});const group=store.saveConnectionGroup(null,{name:'manual',members:[a.id,b.id],selection:{mode:'select',selectedId:b.id}}),snapshot=backups.capture();
  const validated=backups.validate(snapshot);store.saveConnectionGroup(group.id,{selection:{mode:'load-balance',strategy:'sticky-sessions'}});backups.apply(validated);assert.equal(store.connectionGroups().find(g=>g.id===group.id).selection.selectedId,b.id);
  const invalid=structuredClone(snapshot);invalid.tables.connection_groups.find(g=>g.id===group.id).selection_settings=JSON.stringify({mode:'select',selectedId:'missing'});assert.throws(()=>backups.validate(invalid));
  const legacy=structuredClone(snapshot);for(const row of legacy.tables.connection_groups)delete row.selection_settings;backups.apply(backups.validate(legacy));assert.equal(store.connectionGroups().find(g=>g.id===group.id).selection.mode,'url-test');
 }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
test('balancing telemetry reports multiple healthy gateways without inventing a selected server or latency',async()=>{
 const a='aaaaaaaa',b='bbbbbbbb',registry={proxies:{'cg-g':{now:'fg-pool-cg-g'},'fg-pool-cg-g':{type:'LoadBalance',all:['p-aaaaaaaa-grp','p-bbbbbbbb-grp']},'p-aaaaaaaa-grp':{history:[{time:new Date().toISOString(),delay:20}]},'p-bbbbbbbb-grp':{history:[{time:new Date().toISOString(),delay:30}]}}};
 const value=await createTelemetryCollector(async path=>path==='/connections'?{connections:[]}:registry)([{id:a},{id:b}],[{id:'g'}]);assert.equal(value.groups.g.balanced,true);assert.equal(value.groups.g.selectedId,null);assert.equal(value.groups.g.ping,null);assert.equal(value.groups.g.httpStatus,'ok');assert.deepEqual(value.groups.g.activeIds,[a,b]);
});
test('backup and API use the same manual membership validation, including dynamic and disabled groups',async()=>{
 const {store,a,b}=setup(),directory=mkdtempSync(join(tmpdir(),'fg-group-reference-'));try{
  await new Auth(store.db).create({username:'admin',password:'Group reference fixture'},true);const backups=new ConfigurationBackups(store,{stateDir:directory});const group=store.saveConnectionGroup(null,{name:'only A',members:[a.id],selection:{mode:'select',selectedId:a.id}});
  assert.throws(()=>store.saveConnectionGroup(group.id,{selection:{mode:'select',selectedId:b.id}}));const snapshot=backups.capture();snapshot.tables.connection_groups.find(row=>row.id===group.id).selection_settings=JSON.stringify({mode:'select',selectedId:b.id});assert.throws(()=>backups.validate(snapshot));
  for(const id of ['builtin-auto',store.saveConnectionGroup(null,{name:'region',kind:'region',regionSettings:{locations:['country:US']}}).id]){const value=backups.capture();value.tables.connection_groups.find(row=>row.id===id).selection_settings=JSON.stringify({mode:'select',selectedId:group.id});assert.throws(()=>backups.validate(value));}
  const direct=store.profiles().find(row=>row.engine==='direct');store.saveConnectionGroup('builtin-auto',{selection:{mode:'select',selectedId:direct.id}});assert.deepEqual(build(store)['proxy-groups'].find(row=>row.name==='cg-builtin-auto').proxies,['REJECT']);store.saveConnectionGroup('builtin-auto',{selection:{mode:'url-test'}});
  const dynamic=store.saveConnectionGroup(null,{name:'through Auto',members:['builtin-auto'],selection:{mode:'select',selectedId:a.id}});store.saveConnectionGroup('builtin-auto',{enabled:false});store.saveConnectionGroup(dynamic.id,{enabled:false});assert.equal(store.connectionGroups().find(row=>row.id===dynamic.id).enabled,false);assert.equal(store.connectionGroups().find(row=>row.id===dynamic.id).selection.selectedId,a.id);backups.validate(backups.capture());
 }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
test('balanced group health is refreshed after normalized transport failure, expiry and recovery without probes',async()=>{
 const {refreshBalancedGroup}=await import('../server/group-telemetry.js'),{routeHealth}=await import('../web/src/lib/route-health.js');const metric={balanced:true,memberIds:['a','b'],activeIds:['a','b'],httpStatus:'ok',ping:20,httpHistory:[{delay:20}]};const profiles={a:{httpStatus:'disabled'},b:{httpStatus:'error'}};
 refreshBalancedGroup(metric,profiles);assert.deepEqual(metric.activeIds,[]);assert.equal(metric.httpStatus,'error');assert.equal(metric.ping,null);assert.deepEqual(metric.httpHistory,[]);assert.equal(routeHealth('g',[],[{id:'g',members:[]}],{available:true,groups:{g:metric}}),'error');
 profiles.b.httpStatus='checking';refreshBalancedGroup(metric,profiles);assert.equal(metric.httpStatus,'unmeasured');profiles.b.httpStatus='ok';refreshBalancedGroup(metric,profiles);assert.deepEqual(metric.activeIds,['b']);assert.equal(metric.httpStatus,'ok');
});
test('supervisor refreshes balanced group state after applying current per-gateway health and enabled state',async()=>{
 const {MihomoSupervisor}=await import('../server/mihomo.js');let state='error';const profile={id:'a',engine:'tor',enabled:true},result={available:true,profiles:{a:{available:true,httpStatus:'ok',ping:20}},groups:{g:{balanced:true,memberIds:['a'],activeIds:['a'],httpStatus:'ok'}}};
 const supervisor={state:'running',collectTelemetry:async()=>result,_routes:{configs:[]},gatewayLocations:{prune:()=>{},get:()=>({status:'unavailable'})},diagnosticLocationResults:new Map(),httpHealth:{get:()=>({httpStatus:state})},tor:{status:()=>({})}};
 const collect=()=>MihomoSupervisor.prototype.telemetry.call(supervisor,[profile],[{id:'g'}]);let value=await collect();assert.equal(value.groups.g.httpStatus,'error');assert.deepEqual(value.groups.g.activeIds,[]);state='ok';value=await collect();assert.equal(value.groups.g.httpStatus,'ok');profile.enabled=false;value=await collect();assert.equal(value.groups.g.httpStatus,'error');assert.deepEqual(value.groups.g.activeIds,[]);
});
test('balance temporarily uses a verified alternate member when the native control URL fails for every member',async()=>{
 let clock=Date.now();const entries=['a','b'].map(id=>({id,tag:id,provider:id,url:'https://canonical.example/',interval:60000,timeout:1000,key:id})),put=[],proxies={g:{now:'REJECT'}};
 const worker=new SharedGatewayHealth(async(path,options)=>{if(options?.method==='PUT'){put.push(options.body.name);proxies[decodeURIComponent(path.split('/').at(-1))].now=options.body.name;return {};}
  if(path==='/proxies')return {proxies};return {providers:Object.fromEntries(entries.map(e=>[e.provider,{proxies:[{name:e.tag,extra:{[e.url]:{alive:false,history:[{time:new Date(clock).toISOString(),delay:0}]}}}]}]))};},{now:()=>clock,alternateMetric:e=>e.id==='b'?{httpStatus:'ok',ping:20,measuredAt:new Date(clock+1).toISOString()}:null});
 worker.configure({entries,groups:[{name:'g',kind:'balance',pool:'native-pool',choices:['a','b']}]});worker.closed=false;await worker.synchronize();assert.equal(put.at(-1),'b');worker.stop();
 proxies.child={now:'REJECT'};proxies.g.now='REJECT';worker.configure({entries,groups:[{name:'child',kind:'fallback',choices:['a','b']},{name:'g',kind:'balance',pool:'native-pool',choices:['child']}]});worker.closed=false;await worker.synchronize();assert.equal(proxies.child.now,'b');assert.equal(proxies.g.now,'child');worker.stop();
});

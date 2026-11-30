import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAdGuardConfig,preserveAdGuardUserRules} from '../server/adguard.js';

test('AdGuard regeneration retains user rules but updates managed DNS listeners',()=>{
 const previous=buildAdGuardConfig().replace('  - "||blocked.example^"','  - "||blocked.example^"\n  - "||metrika.yandex.ru^"')+'other_setting: true\n';
 const config=preserveAdGuardUserRules(buildAdGuardConfig({listenPort:53054}),previous);
 assert.match(config,/metrika\.yandex\.ru/);
 assert.match(config,/port: 53054/);
 assert.doesNotMatch(config,/other_setting/);
});

test('AdGuard preserves intentional empty lists and multiline rule text',()=>{
 assert.match(preserveAdGuardUserRules(buildAdGuardConfig(),'user_rules: []\nfilters: []\n'),/user_rules: \[\]/);
 const section='user_rules:\n  - >-\n    ||metrika.yandex.ru^\n  - "@@||allowed.example^"\n';
 assert.ok(preserveAdGuardUserRules(buildAdGuardConfig(),section+'filters: []\n').includes(section));
 assert.equal(preserveAdGuardUserRules(buildAdGuardConfig(),'schema_version: 34\n'),buildAdGuardConfig());
});

test('concurrent rule edits retain other rules and hide the managed health probe',async()=>{
 const {AdGuardSupervisor}=await import('../server/adguard.js');
 let rules=['||blocked.example^','||metrika.yandex.ru^'];
 const filter=new AdGuardSupervisor({request:async(url,options)=>{
  if(url.endsWith('filtering/status'))return Response.json({user_rules:[...rules]});
  if(url.endsWith('filtering/set_rules')){await new Promise(resolve=>setTimeout(resolve,10));rules=JSON.parse(options.body).rules;}
  return new Response('',{status:200});
 }});
 assert.deepEqual(await filter.userRules(),['||metrika.yandex.ru^']);
 await Promise.all([filter.reconcileUserRules([],['||one.example^']),filter.reconcileUserRules([],['||two.example^'])]);
 assert.deepEqual(new Set(await filter.userRules()),new Set(['||metrika.yandex.ru^','||one.example^','||two.example^']));
 await filter.reconcileUserRules(['||one.example^'],[]);
 assert.ok(rules.includes('||metrika.yandex.ru^'));
 assert.ok(rules.includes('||blocked.example^'));

});

test('AdGuard dashboard statistics use native history, cache and do not turn failures into zeroes',async()=>{
 const {AdGuardSupervisor}=await import('../server/adguard.js');let requests=0;
 const filter=new AdGuardSupervisor({request:async url=>{requests++;assert.ok(url.endsWith('/control/stats'));return Response.json({time_units:'hours',num_dns_queries:120,num_blocked_filtering:20,dns_queries:[80,40],blocked_filtering:[15,5]});}});
 const [a,b]=await Promise.all([filter.statistics(),filter.statistics()]);assert.deepEqual(a,b);assert.equal(requests,1);assert.equal(a.queries,120);assert.equal(a.blocked,20);assert.equal(a.samples[1].time-a.samples[0].time,3600000);assert.deepEqual(a.samples.map(s=>s.queries),[80,40]);await filter.statistics();assert.equal(requests,1);
 const failed=new AdGuardSupervisor({request:async()=>{throw Error('offline');}});assert.deepEqual(await failed.statistics(),{available:false,samples:[]});
});

test('AdGuard protection defaults on for older settings and validates explicit states',async()=>{
 const {normalizeAdGuardSettings}=await import('../shared/adguard-policy.js');assert.equal(normalizeAdGuardSettings({}).protectionEnabled,true);assert.equal(normalizeAdGuardSettings({protectionEnabled:false}).protectionEnabled,false);assert.throws(()=>normalizeAdGuardSettings({protectionEnabled:'false'}));assert.match(buildAdGuardConfig({protectionEnabled:false}),/protection_enabled: false/);
});
test('AdGuard protection uses the official control endpoint and rolls back failed configuration',async()=>{
 const {AdGuardSupervisor}=await import('../server/adguard.js');let enabled=true,fail=false;const updates=[];
 const filter=new AdGuardSupervisor({request:async(url,options)=>{
  if(url.endsWith('/dns_info'))return Response.json({protection_enabled:enabled,cache_size:4194304,cache_enabled:true,blocked_response_ttl:10});
  if(url.endsWith('/querylog/config'))return Response.json({enabled:true,interval:86400000});
  if(url.endsWith('/protection')){enabled=JSON.parse(options.body).enabled;updates.push(enabled);}
  if(fail&&url.endsWith('/querylog/config/update')){fail=false;return new Response('',{status:500});}
  return new Response('',{status:200});
 }});
 assert.equal((await filter.configuration()).protectionEnabled,true);await filter.configure({protectionEnabled:false});assert.equal(enabled,false);assert.equal(filter.status().protectionEnabled,false);assert.deepEqual(updates,[false]);
 fail=true;await assert.rejects(filter.configure({protectionEnabled:true}));assert.equal(enabled,false);assert.deepEqual(updates,[false,true,false]);assert.equal(filter.status().protectionEnabled,false);
});
test('disabled AdGuard protection survives portable configuration restore',async()=>{
 const {Store}=await import('../server/store.js'),{Auth}=await import('../server/auth.js'),{ConfigurationBackups}=await import('../server/configuration-backup.js'),{mkdtempSync,rmSync}=await import('node:fs'),{join}=await import('node:path'),{tmpdir}=await import('node:os');const dir=mkdtempSync(join(tmpdir(),'fg-protection-backup-')),other=mkdtempSync(join(tmpdir(),'fg-protection-restore-')),store=new Store(':memory:'),target=new Store(':memory:');
 try{await new Auth(store.db).create({username:'admin',password:'Fixture password 12345'},true);new Auth(target.db);store.saveAdGuardSettings({protectionEnabled:false,subscriptions:[{url:'https://fixture.invalid/list',enabled:true}]});const backup=new ConfigurationBackups(store,{stateDir:dir,present:v=>v}),restore=new ConfigurationBackups(target,{stateDir:other,present:v=>v});restore.apply(restore.validate(backup.capture()));assert.equal(target.adGuardSettings().protectionEnabled,false);assert.equal(target.adGuardSettings().subscriptions[0].enabled,true);}finally{store.close();target.close();rmSync(dir,{recursive:true,force:true});rmSync(other,{recursive:true,force:true});}
});
test('accepted protection settings do not claim filtering without a blocked DNS response',async()=>{
 const {AdGuardSupervisor}=await import('../server/adguard.js');let blocked=false;const filter=new AdGuardSupervisor({queryDns:async()=>({rcode:0,addresses:[blocked?'0.0.0.0':'203.0.113.8']}),request:async url=>url.endsWith('/dns_info')?Response.json({protection_enabled:true,cache_enabled:true,cache_size:4194304,blocked_response_ttl:10}):url.endsWith('/querylog/config')?Response.json({enabled:true,interval:86400000}):new Response('',{status:200})});
 await filter.configure({protectionEnabled:true});assert.equal(filter.status().protectionEnabled,true);assert.equal(filter.status().filtering,false);assert.match(filter.status().error,/unconfirmed/);blocked=true;await filter.configure({protectionEnabled:true});assert.equal(filter.status().filtering,true);assert.equal(filter.status().error,null);await filter.configure({protectionEnabled:false});assert.equal(filter.status().filtering,false);assert.equal(filter.status().error,null);
});

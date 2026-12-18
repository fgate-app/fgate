import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';
import {GatewaySubscriptions} from '../server/gateway-subscriptions.js';
import {SubscriptionRecovery} from '../server/subscription-recovery.js';
import {CONFIGURATION_FILES} from '../server/configuration-files.js';

async function fixture(run,{initialBody}={}){
 const dir=mkdtempSync(join(tmpdir(),'fg-recovery-')),store=new Store(':memory:');let now=Date.now(),body=initialBody || 'socks5://user:old@old.example.com:1080#VPN',calls=0,applies=0,blocked=false,pause=null;
 const metrics=new Map(),sup={healthPolicy:{interval:60000},recoveryWanted:true,status:()=>({state:'running'}),httpHealthTransport:()=>({state:'ready'}),httpHealth:{get:p=>metrics.get(p.id)}};
 const routes=()=>sup._routes={profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all()};
 const service=new GatewaySubscriptions(store,{stateDir:dir,now:()=>now,apply:async()=>{applies++;routes();},fetchImpl:async(url,options)=>{calls++;if(pause)await pause;if(blocked)throw Error('PRIVATE URL TOKEN');return new Response(body);}});
 const preview=await service.preview({name:'Provider',url:'https://source.example.com/SECRET',intervalHours:6}),source=await service.save(null,{token:preview.token,selected:preview.selected});const id=service.repository.get(source.id).members[0].profileId;store.updateProfile(id,{enabled:true});routes();
 let recovery=new SubscriptionRecovery(store,service,sup,{stateDir:dir,now:()=>now});
 const fail=(ids=[id])=>{for(const profileId of ids)metrics.set(profileId,{httpStatus:'error',measuredAt:new Date(now).toISOString(),httpHistory:[{time:new Date(now-60000).toISOString(),delay:null},{time:new Date(now).toISOString(),delay:null}]});};
 const state=()=>recovery.snapshot()[source.id]?.recovery?.state;
 try{await run({store,service,sup,dir,source,id,metrics,routes,fail,state,get recovery(){return recovery;},now:()=>now,advance:(ms=360000)=>now+=ms,set:value=>body=value,block:()=>blocked=true,calls:()=>calls,applies:()=>applies,pause:p=>pause=p,restart:async()=>{await recovery.close();recovery=new SubscriptionRecovery(store,service,sup,{stateDir:dir,now:()=>now});}});}finally{await service.close();await recovery.close();store.close();rmSync(dir,{recursive:true,force:true});}
}

test('two completed cached failures update before schedule, preserve bindings and verify only fresh health',()=>fixture(async f=>{
 const {store,id,service,source}=f,group=store.saveConnectionGroup(null,{name:'VPNs',members:[id]}),rule=store.addRouteGroup({name:'Sites',entries:['example.org'],routeId:id});const before=store.profileSnapshot(id);f.advance();f.fail();f.set('socks5://user:new@new.example.com:1081#VPN');
 await f.recovery.tick();assert.equal(f.calls(),2);assert.equal(f.state(),'checking');assert.ok(store.profileSnapshot(id).config.config.includes('new.example.com'));assert.equal(store.profileSnapshot(id).profile.enabled,1);assert.equal(store.routeGroup(rule.id).routeId,id);assert.deepEqual(store.connectionGroups().find(g=>g.id===group.id).members,[id]);assert.equal(before.profile.id,id);
 await f.recovery.tick();assert.equal(f.state(),'checking','old failure is not proof of recovery');assert.equal(f.calls(),2);
 f.advance(60000);f.metrics.set(id,{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});await f.recovery.tick();assert.equal(f.state(),'recovered');assert.equal(f.calls(),2);assert.equal(service.repository.get(source.id).error,null);
 const runtime=readFileSync(join(f.dir,'subscription-recovery.json'),'utf8');assert.ok(!runtime.includes('SECRET'));assert.ok(!runtime.includes('new.example.com'));assert.equal(statSync(join(f.dir,'subscription-recovery.json')).mode&0o777,0o600);assert.ok(!CONFIGURATION_FILES.includes('subscription-recovery.json'));
}));

test('idle, partial/site-only failures, stale/config-changed samples and stopped dependencies do not refresh',()=>fixture(async f=>{
 f.advance();f.fail();const good=f.metrics.get(f.id);
 for(const value of [undefined,{...good,httpStatus:'checking'},{...good,httpStatus:'ok'},{...good,httpHistory:good.httpHistory.slice(-1)},{...good,httpHistory:[{...good.httpHistory[0],delay:10},good.httpHistory[1]]},{...good,measuredAt:new Date(f.now()-600000).toISOString()}]){f.metrics.set(f.id,value);await f.recovery.tick();assert.equal(f.calls(),1);}
 f.fail();f.sup.httpHealthTransport=()=>({state:'connecting'});await f.recovery.tick();assert.equal(f.calls(),1);f.sup.httpHealthTransport=()=>({state:'ready'});
 f.sup.recoveryWanted=false;await f.recovery.tick();assert.equal(f.calls(),1);f.sup.recoveryWanted=true;
 f.store.updateProfile(f.id,{enabled:false});await f.recovery.tick();assert.equal(f.calls(),1);f.store.updateProfile(f.id,{enabled:true,value:'socks5://changed.example.com:1080#VPN'});await f.recovery.tick();assert.equal(f.calls(),1);
}));

test('disabled subscriptions, disabled wrappers and boot-time stale failures never enable themselves',()=>fixture(async f=>{
 f.fail();await f.recovery.tick();assert.equal(f.calls(),1);
 f.advance();f.fail();const wrapper=f.store.importProfile({value:'socks5://wrapper.example.com:1080#Wrapper'});f.store.updateProfile(wrapper.id,{enabled:false});f.store.updateProfile(f.id,{gatewayId:wrapper.id});f.routes();await f.recovery.tick();assert.equal(f.calls(),1);
 f.store.updateProfile(f.id,{gatewayId:null});f.routes();const row=f.service.repository.get(f.source.id);row.enabled=false;f.service.repository.save(row);await f.recovery.tick();assert.equal(f.calls(),1);assert.equal(f.store.profileSnapshot(wrapper.id).profile.enabled,0);
}));

test('unchanged subscriptions skip engine reapply, back off and survive restart without exporting cooldowns',()=>fixture(async f=>{
 f.advance();f.fail();await f.recovery.tick();assert.equal(f.state(),'unchanged');assert.equal(f.calls(),2);assert.equal(f.applies(),1);
 f.advance(60000);f.fail();await f.recovery.tick();assert.equal(f.calls(),2);
 f.advance(300000);f.fail();await f.recovery.tick();assert.equal(f.calls(),3);assert.equal(f.applies(),1);
 await f.restart();f.advance(360000);f.fail();await f.recovery.tick();assert.equal(f.calls(),3,'persisted ten-minute backoff survives process restart');f.advance(300000);f.fail();await f.recovery.tick();assert.equal(f.calls(),4);
}));

test('failed/empty downloads preserve live configs and do not expose secrets',()=>fixture(async f=>{
 const before=f.store.profileSnapshot(f.id);f.advance();f.fail();f.set('');await f.recovery.tick();assert.equal(f.state(),'failed');assert.deepEqual(f.store.profileSnapshot(f.id),before);assert.ok(!JSON.stringify(f.recovery.snapshot()).includes('SECRET'));
 f.advance(360000);f.fail();f.block();await f.recovery.tick();assert.deepEqual(f.store.profileSnapshot(f.id),before);assert.equal(f.state(),'failed');assert.equal(f.calls(),3);
}));

test('manual refresh joins same-scope requests and suppresses immediate automatic refresh',()=>fixture(async f=>{
 f.advance();f.fail();let release;f.pause(new Promise(resolve=>release=resolve));const a=f.service.refresh(f.source.id),b=f.service.refresh(f.source.id);assert.equal(a,b);await new Promise(resolve=>setImmediate(resolve));await f.recovery.tick();assert.equal(f.calls(),2);release();await Promise.all([a,b]);await f.recovery.tick();assert.equal(f.calls(),2);
}));

test('concurrent ticks share one task; disabling a gateway in flight is preserved',()=>fixture(async f=>{
 f.advance();f.fail();f.set('socks5://user:new@rotated.example.com:1080#VPN');let release;f.pause(new Promise(resolve=>release=resolve));const a=f.recovery.tick(),b=f.recovery.tick();assert.equal(a,b);await new Promise(resolve=>setImmediate(resolve));f.store.updateProfile(f.id,{enabled:false});release();await a;assert.equal(f.calls(),2);assert.equal(f.store.profileSnapshot(f.id).profile.enabled,0);
 f.advance();await f.recovery.tick();assert.equal(f.state(),'unconfirmed');assert.equal(f.calls(),2);
}));

test('all failed members coalesce into one refresh; healthy members and wrappers retain saved state',()=>fixture(async f=>{
 f.set('socks5://user:old@old.example.com:1080#VPN\nsocks5://other.example.com:1080#Second');await f.service.refresh(f.source.id);let details=f.service.details(f.source.id);
 await f.service.configure(f.source.id,{name:details.name,url:details.url,intervalHours:6,enabled:true,states:details.records.map(r=>({key:r.key,enabled:true}))});details=f.service.details(f.source.id);const ids=details.records.map(r=>r.profileId);f.routes();const before=f.calls();f.advance();f.fail(ids);await f.recovery.tick();assert.equal(f.calls(),before+1);assert.equal(f.state(),'unchanged');assert.ok(ids.every(id=>f.store.profileSnapshot(id).profile.enabled===1));
}));

test('verification never reports success from unchanged timestamps or after its deadline without observations',()=>fixture(async f=>{
 f.advance();f.fail();f.set('socks5://user:new@new.example.com:1080#VPN');await f.recovery.tick();assert.equal(f.state(),'checking');
 f.metrics.set(f.id,{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});await f.recovery.tick();assert.equal(f.state(),'checking');f.advance();f.metrics.clear();await f.recovery.tick();assert.equal(f.state(),'unconfirmed');
}));

test('rotated subscription restores real HTTP transfer through its replacement proxy before scheduled update',async()=>{
 const {createServer,request}=await import('node:http');const {curlRequest,createResourceFetch}=await import('../server/resource-fetch.js');const {gatewayEditor}=await import('../server/gateway-editor.js');
 const dir=mkdtempSync(join(tmpdir(),'fg-recovery-wire-')),store=new Store(':memory:'),servers=[];let now=Date.now(),oldWorks=true,subscriptionBody='',sourceLoads=0;
 const listen=async handler=>{const server=createServer(handler);servers.push(server);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return server;};
 let service,recovery;
 try{
  const target=await listen((req,res)=>res.end('Real fixture data transferred')),targetUrl='http://127.0.0.1:'+target.address().port+'/data';
  const forward=(req,res)=>{const upstream=request(targetUrl,r=>{res.writeHead(r.statusCode);r.pipe(res);});upstream.on('error',()=>{res.statusCode=502;res.end();});req.pipe(upstream);};
  const oldProxy=await listen((req,res)=>{if(!oldWorks){res.statusCode=503;res.end();}else forward(req,res);}),newProxy=await listen(forward);
  const config=server=>'http://fg-geo:fixture-secret-123456@127.0.0.1:'+server.address().port+'#VPN';subscriptionBody=config(oldProxy);
  const source=await listen((req,res)=>{sourceLoads++;res.end(subscriptionBody);});
  const fetchImpl=createResourceFetch({request:(url,options)=>curlRequest('http://127.0.0.1:'+source.address().port,options)}),metrics=new Map(),sup={status:()=>({state:'running'}),httpHealthTransport:()=>({state:'ready'}),httpHealth:{get:p=>metrics.get(p.id)}};
  const apply=()=>sup._routes={profiles:store.profiles(),configs:store.db.prepare('SELECT * FROM profile_configs').all()};
  service=new GatewaySubscriptions(store,{stateDir:dir,fetchImpl,now:()=>now,apply:async()=>apply()});const preview=await service.preview({name:'Wire fixture',url:'https://source.example.com/PRIVATE',intervalHours:24}),row=await service.save(null,{token:preview.token,selected:preview.selected}),id=service.repository.get(row.id).members[0].profileId;store.updateProfile(id,{enabled:true});apply();const rule=store.addRouteGroup({name:'Wire route',entries:['example.org'],routeId:id});
  const transfer=async()=>{const fields=gatewayEditor(store.profileSnapshot(id)).fields;return curlRequest(targetUrl,{gateway:{port:Number(fields.port),secret:'fixture-secret-123456'},maxBytes:1000,timeoutMs:2000});};
  assert.equal((await transfer()).body.toString(),'Real fixture data transferred');recovery=new SubscriptionRecovery(store,service,sup,{stateDir:dir,now:()=>now});oldWorks=false;subscriptionBody=config(newProxy);now+=360000;
  for(const offset of [60000,0]){assert.equal((await transfer()).status,503);const metric=metrics.get(id) || {httpHistory:[]};metric.httpHistory.push({time:new Date(now-offset).toISOString(),delay:null});metric.httpStatus='error';metric.measuredAt=new Date(now-offset).toISOString();metrics.set(id,metric);}
  await recovery.tick();assert.equal(sourceLoads,2);assert.equal(store.routeGroup(rule.id).routeId,id);assert.equal(store.profileSnapshot(id).profile.enabled,1);assert.equal((await transfer()).body.toString(),'Real fixture data transferred');assert.equal(recovery.snapshot()[row.id].recovery.state,'checking');
  now+=60000;metrics.set(id,{httpStatus:'ok',measuredAt:new Date(now).toISOString()});await recovery.tick();assert.equal(recovery.snapshot()[row.id].recovery.state,'recovered');
 }finally{await service?.close();await recovery?.close();store.close();await Promise.all(servers.map(server=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})));rmSync(dir,{recursive:true,force:true});}
});

test('manual engine stop during download cancels automatic apply without restarting services',()=>fixture(async f=>{
 const before=f.store.profileSnapshot(f.id);f.advance();f.fail();f.set('socks5://new.example.com:1080#VPN');let release;f.pause(new Promise(resolve=>release=resolve));const task=f.recovery.tick();await new Promise(resolve=>setImmediate(resolve));f.sup.recoveryWanted=false;release();await task;assert.deepEqual(f.store.profileSnapshot(f.id),before);assert.equal(f.applies(),1);assert.equal(f.state(),'failed');
}));

test('fingerprints include DPI and Geph wrapper data from the shared route-config reader',()=>fixture(async f=>{
 const {gatewayRouteConfigs}=await import('../server/route-runtime.js');const geph=f.store.profiles().find(p=>p.engine==='geph');let key='fixture-key';f.store.gephKey=()=>key;f.store.db.prepare('UPDATE profiles SET enabled=1 WHERE id=?').run(geph.id);f.store.updateProfile(f.id,{gatewayId:geph.id});
 f.sup._routes={profiles:f.store.profiles(),configs:gatewayRouteConfigs(f.store)};f.advance();f.fail();await f.recovery.tick();assert.equal(f.state(),'unchanged');assert.equal(f.calls(),2);
 f.advance();f.fail();key='changed-key-not-applied';await f.recovery.tick();assert.equal(f.calls(),2,'cached health from another wrapper credential must not trigger refresh');
}));

test('portable backup retains subscription links and switches but not device recovery cooldowns',()=>fixture(async f=>{
 const {ConfigurationBackups,encryptConfiguration,decryptConfiguration,generateBackupSecret}=await import('../server/configuration-backup.js');const {Auth}=await import('../server/auth.js');await new Auth(f.store.db).create({username:'admin',password:'Fixture password 12345'},true);
 const group=f.store.saveConnectionGroup(null,{name:'VPN',members:[f.id]}),rule=f.store.addRouteGroup({name:'Services',entries:['example.org'],routeId:group.id});f.advance();f.fail();await f.recovery.tick();
 const backups=new ConfigurationBackups(f.store,{stateDir:f.dir,present:v=>v}),secret=generateBackupSecret(),bytes=await encryptConfiguration(backups.capture(),secret),target=new Store(':memory:'),dir=mkdtempSync(join(tmpdir(),'fg-recovery-restore-'));new Auth(target.db);let restored,recovery;
 try{
  const restore=new ConfigurationBackups(target,{stateDir:dir,present:v=>v});restore.apply(restore.validate(await decryptConfiguration(bytes,secret)));
  restored=new GatewaySubscriptions(target,{stateDir:dir,fetchImpl:async()=>{throw Error('must not download on restore');}});recovery=new SubscriptionRecovery(target,restored,f.sup,{stateDir:dir,now:f.now});
  assert.deepEqual(recovery.snapshot(),{});assert.equal(target.profileSnapshot(f.id).profile.enabled,1);assert.equal(target.routeGroup(rule.id).routeId,group.id);assert.deepEqual(target.connectionGroups().find(g=>g.id===group.id).members,[f.id]);assert.equal(restored.repository.get(f.source.id).members[0].profileId,f.id);await recovery.tick();assert.deepEqual(recovery.snapshot(),{});
 }finally{await restored?.close();await recovery?.close();target.close();rmSync(dir,{recursive:true,force:true});}
}));

test('expired subscription preserves configurations and bounded retries instead of treating an error page as configs',()=>fixture(async f=>{
 const before=f.store.profileSnapshot(f.id);f.advance();f.fail();f.service.fetchImpl=async()=>new Response('Subscription expired',{status:403});await f.recovery.tick();assert.equal(f.state(),'failed');assert.deepEqual(f.store.profileSnapshot(f.id),before);assert.ok(!JSON.stringify(f.recovery.snapshot()).includes('Subscription expired'));f.advance(60000);f.fail();await f.recovery.tick();assert.equal(f.state(),'failed');
}));

test('partial recovery is reported after the verification window, without an immediate same-round retry',()=>fixture(async f=>{
 f.set('socks5://user:old@old.example.com:1080#VPN\nsocks5://other.example.com:1080#Second');await f.service.refresh(f.source.id);let details=f.service.details(f.source.id);await f.service.configure(f.source.id,{name:details.name,url:details.url,intervalHours:6,enabled:true,states:details.records.map(r=>({key:r.key,enabled:true}))});details=f.service.details(f.source.id);const ids=details.records.map(r=>r.profileId);f.routes();f.advance();f.fail(ids);f.set('socks5://user:new@new.example.com:1080#VPN\nsocks5://other.example.com:1080#Second');await f.recovery.tick();assert.equal(f.state(),'checking');const calls=f.calls();
 f.advance(300000);f.metrics.set(ids[0],{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});f.fail([ids[1]]);await f.recovery.tick();assert.equal(f.state(),'partial');assert.equal(f.calls(),calls);
}));

test('semantically unchanged JSON retains live bytes and health fingerprints while updating the cache',()=>{
 const proxy={name:'VPN',type:'socks5',server:'old.example.com',port:1080,username:'user',password:'old'};
 return fixture(async f=>{
  const before=f.store.profileSnapshot(f.id),applies=f.applies();f.set(JSON.stringify({proxies:[Object.fromEntries(Object.entries(proxy).reverse())]}));f.advance();f.fail();await f.recovery.tick();assert.equal(f.state(),'unchanged');assert.equal(f.applies(),applies);assert.deepEqual(f.store.profileSnapshot(f.id),before);const calls=f.calls();f.advance();f.fail();await f.recovery.tick();assert.equal(f.calls(),calls+1,'unchanged cache must not make future health appear to belong to another config');assert.equal(f.applies(),applies);
 },{initialBody:JSON.stringify({proxies:[proxy]})});
});


test('unchanged subscription recovers its status on fresh cached health without another download',()=>fixture(async f=>{
 f.advance();f.fail();await f.recovery.tick();assert.equal(f.state(),'unchanged');const calls=f.calls();
 f.metrics.set(f.id,{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});await f.recovery.tick();assert.equal(f.state(),'unchanged');
 f.advance(60000);f.metrics.set(f.id,{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});await f.recovery.tick();assert.equal(f.state(),'recovered');assert.equal(f.calls(),calls);
}));

test('manual subscription edits clear stale recovery overlays while preserving same-source cooldown',()=>fixture(async f=>{
 f.advance();f.fail();await f.recovery.tick();const attempts=f.recovery.entry(f.service.repository.get(f.source.id)).lastAttempt;let details=f.service.details(f.source.id);
 await f.service.configure(f.source.id,{name:'Renamed',url:details.url,intervalHours:12,enabled:true,states:details.records.map(r=>({key:r.key,enabled:r.enabled}))});assert.equal(f.state(),undefined);assert.equal(f.recovery.entry(f.service.repository.get(f.source.id)).lastAttempt,attempts);assert.equal(f.recovery.allowed(f.service.repository.get(f.source.id)),false);
 f.advance();f.fail();await f.recovery.tick();assert.equal(f.state(),'unchanged');
 const preview=await f.service.preview({id:f.source.id,name:'New source',url:'https://new-source.example.com/SECRET',intervalHours:6});details=f.service.details(f.source.id);
 await f.service.configure(f.source.id,{name:'New source',url:'https://new-source.example.com/SECRET',intervalHours:6,enabled:true,token:preview.token,states:details.records.map(r=>({key:r.key,enabled:r.enabled}))});assert.equal(f.state(),undefined);assert.equal(f.recovery.entries.has(f.source.id),false);
}));

test('subscription and member deletion clear recovery immediately without relying on a running engine',()=>fixture(async f=>{
 f.advance();f.fail();await f.recovery.tick();assert.equal(f.state(),'unchanged');await f.service.removeGateway(f.id);assert.equal(f.state(),undefined);
 const row=f.service.repository.get(f.source.id);assert.equal(row.members.length,0);f.recovery.entries.set(row.id,{id:row.id,state:'failed',source:{count:1}});f.sup.recoveryWanted=false;f.service.remove(row.id);assert.equal(f.state(),undefined);assert.equal(f.recovery.entries.has(row.id),false);
}));

test('invalid runtime elements do not discard a valid persisted subscription backoff',()=>fixture(async f=>{
 for(const interval of [360000,360000,660000]){f.advance(interval);f.fail();await f.recovery.tick();}
 const path=join(f.dir,'subscription-recovery.json'),state=JSON.parse(readFileSync(path,'utf8')),entry=state.entries[0],calls=f.calls();assert.equal(entry.attempts,3);
 state.entries=[null,{...entry,id:'invalid',nextAt:-1},...state.entries];writeFileSync(path,JSON.stringify(state));await f.restart();f.advance(360000);f.fail();await f.recovery.tick();assert.equal(f.calls(),calls);assert.equal(f.recovery.entry(f.service.repository.get(f.source.id)).nextAt,entry.nextAt);
}));

test('never-attempted failing subscriptions precede an eligible repeated failure without extra downloads',()=>fixture(async f=>{
 f.advance();f.fail();await f.recovery.tick();const last=f.recovery.entry(f.service.repository.get(f.source.id)).lastAttempt;
 const preview=await f.service.preview({name:'Second',url:'https://second.example.com/SECRET',intervalHours:6}),source=await f.service.save(null,{token:preview.token,selected:preview.selected}),id=f.service.repository.get(source.id).members[0].profileId;f.store.updateProfile(id,{enabled:true});f.routes();
 f.advance();f.fail([f.id,id]);const before=f.calls();await f.recovery.tick();assert.equal(f.calls(),before+1);assert.equal(f.recovery.entry(f.service.repository.get(f.source.id)).lastAttempt,last);assert.equal(f.recovery.entry(f.service.repository.get(source.id)).lastAttempt,f.now());
}));

test('fresh success from a later wrapper configuration is not attributed to an earlier automatic update',()=>fixture(async f=>{
 f.advance();f.fail();f.set('socks5://new.example.com:1080#VPN');await f.recovery.tick();assert.equal(f.state(),'checking');
 const wrapper=f.store.importProfile({value:'socks5://wrapper.example.com:1080#Wrapper'});f.store.updateProfile(wrapper.id,{enabled:true});f.store.updateProfile(f.id,{gatewayId:wrapper.id});f.routes();f.advance(60000);f.metrics.set(f.id,{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});await f.recovery.tick();assert.equal(f.state(),'checking');
 f.advance(300000);f.metrics.set(f.id,{httpStatus:'ok',measuredAt:new Date(f.now()).toISOString()});await f.recovery.tick();assert.equal(f.state(),'unconfirmed');
}));

test('failed routing rollback surfaces its actual failure while restoring stored subscription configs',()=>fixture(async f=>{
 const before=f.store.profileSnapshot(f.id);f.advance();f.fail();f.set('socks5://new.example.com:1080#VPN');let applies=0;f.service.apply=async()=>{applies++;throw Error('Private transport details');};await f.recovery.tick();assert.equal(applies,2);assert.equal(f.state(),'failed');assert.match(f.recovery.snapshot()[f.source.id].error,/Could not restore routing/);assert.deepEqual(f.store.profileSnapshot(f.id),before);assert.ok(!JSON.stringify(f.recovery.snapshot()).includes('Private transport'));
}));


test('long-running subscription preview keeps its reserved slot while another preview prunes expired tokens',()=>fixture(async f=>{
 let started,release,calls=0;const ready=new Promise(resolve=>started=resolve),wait=new Promise(resolve=>release=resolve);f.service.probeLocation=async()=>{if(++calls===1){started();await wait;}return {countryCode:'US'};};
 const slow=f.service.preview({name:'Slow',url:'https://slow.example.com/source'});await ready;f.advance(360000);const fast=await f.service.preview({name:'Fast',url:'https://fast.example.com/source'});assert.ok(f.service.previews.has(fast.token));release();const result=await slow;assert.ok(f.service.previews.has(result.token));assert.equal(f.service.previews.get(result.token).pending,false);assert.equal(f.service.previews.size,2);
}));

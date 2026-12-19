import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Store} from '../server/store.js';
import {MihomoSupervisor} from '../server/mihomo.js';import {Auth} from '../server/auth.js';
import {DeviceStateMonitor,probeDevice} from '../server/device-state-monitor.js';
import {TelegramNotifications} from '../server/telegram.js';import {telegramMessage} from '../shared/telegram-messages.js';
import {telegramState} from '../server/telegram-state.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {createClientPresenceCache} from '../server/client-status.js';
import {createTransitClients} from '../server/transit-clients.js';
const token='123456789:THIS_IS_A_FAKE_TEST_TOKEN_123456789';
const local={mac:'02:00:00:00:00:01',ip:'10.20.0.5',hostname:'TV'},transit={ip:'192.0.2.24',hostname:'Laptop',transit:true};
async function fixture(action){
 const store=new Store(':memory:'),dir=mkdtempSync(join(tmpdir(),'fg-device-monitor-'));let time=1000000,echo=true,rows=[{...local,online:true},{...transit,online:null}],calls=0,metrics=0;const sent=[];
 store.saveClientSettings({...local,trackState:true});store.saveClientSettings({...transit,trackState:true},{transit:true});
 const notifier=new TelegramNotifications(store,{stateDir:dir,now:()=>time,fetchImpl:async(url,o)=>{sent.push(JSON.parse(o.body));return new Response('{"ok":true}');}});
 notifier.configure({enabled:true,token,chatIds:['123456'],categories:['devices']});
 const monitor=new DeviceStateMonitor({now:()=>time,probe:async()=>{calls++;return echo;}});
 let telemetry={available:true,profiles:{},groups:{}};const supervisor={telemetry:async(profiles,groups,options)=>{assert.equal(options.includeUdp,false);metrics++;return telemetry;}};
 const setup=()=>({transit:{enabled:true,mode:'manual',subnets:['192.0.2.0/24']}});
 const tick=()=>monitor.tick(notifier,{store,supervisor,setup,clients:async()=>rows});
 const advance=()=>{time+=30000;};
 try{await action({store,dir,notifier,monitor,tick,advance,sent,supervisor,setup,get calls(){return calls;},get metrics(){return metrics;},set echo(v){echo=v;},set rows(v){rows=v;},set telemetry(v){telemetry=v;}});}finally{monitor.stop();notifier.stop();store.close();rmSync(dir,{recursive:true,force:true});}
}
test('tracking preferences are opt-in, validated and independent of names; legacy updates preserve them',async()=>{
 const store=new Store(':memory:');try{
  assert.deepEqual(store.deviceTracking(),[]);store.saveClientSettings({...local,trackState:true});store.saveClientSettings({...transit,trackState:true},{transit:true});
  store.saveClientSettings({...local,hostname:'Renamed'});assert.equal(store.deviceTracking().length,2);
  store.saveClientSettings({...transit,hostname:''},{transit:true});assert.equal(store.transitClientNames().length,0);assert.equal(store.deviceTracking().length,2);
  assert.throws(()=>store.saveClientSettings({...local,hostname:'Wrong',trackState:'yes'}));assert.equal(store.staticLease(local.mac).hostname,'Renamed');
  store.saveClientSettings({...local,trackState:false});assert.deepEqual(store.deviceTracking().map(r=>r.id),['ip:192.0.2.24']);
  for(let i=1;i<128;i++)store.saveClientSettings({ip:`192.0.3.${i}`,hostname:'',trackState:true},{transit:true});
  assert.throws(()=>store.saveClientSettings({ip:'192.0.4.1',hostname:'Not saved',trackState:true},{transit:true}));assert.ok(!store.transitClientNames().some(row=>row.ip==='192.0.4.1'));
 }finally{store.close();}
});
test('presence confirms three observations, remains silent at startup, throttles transitions and skips unknown probes',()=>fixture(async f=>{
 await f.tick();assert.equal(f.notifier.state.queue.length,0);assert.equal(f.calls,1);
 await f.tick();assert.equal(f.calls,1);
 f.echo=false;f.rows=[{...local,online:false},{...transit,online:null}];
 for(let i=0;i<2;i++){f.advance();await f.tick();assert.equal(f.notifier.state.queue.length,0);}
 f.advance();await f.tick();assert.equal(f.notifier.state.queue.length,2);assert.ok(f.notifier.state.queue.every(e=>e.kind==='deviceOffline'));
 await f.notifier.deliver();assert.match(f.sent[0].text,/TV|Laptop/);assert.match(f.sent[0].text,/not responding/);
 f.echo=true;f.rows=[{...local,online:true},{...transit,online:null}];for(let i=0;i<9;i++){f.advance();await f.tick();}
 assert.ok(!f.notifier.state.queue.some(e=>e.kind==='deviceOnline'));f.advance();await f.tick();assert.ok(f.notifier.state.queue.some(e=>e.kind==='deviceOnline'));
 f.echo=null;f.rows=[{...transit,online:false}];for(let i=0;i<4;i++){f.advance();await f.tick();}
 assert.equal(f.monitor.entries.has('ip:192.0.2.24:presence'),false);
}));
test('devices that never answer ICMP stay unknown; lack of transit traffic does not mean offline',()=>fixture(async f=>{
 f.echo=false;f.rows=[{...transit,online:false}];for(let i=0;i<6;i++){await f.tick();f.advance();}assert.equal(f.notifier.state.queue.length,0);assert.equal(f.monitor.entries.has('ip:192.0.2.24:presence'),false);
}));
test('gateway failure is grouped across devices and uses one existing telemetry snapshot without health requests',()=>fixture(async f=>{
 const profile=f.store.importProfile({value:'socks5://fixture.example:1080#VPN'});
 for(const row of [local,transit])f.store.addDeviceRoute({name:row.hostname,identifier:row.ip,routeId:profile.id});
 f.telemetry={available:true,profiles:{[profile.id]:{httpStatus:'ok'}},groups:{}};await f.tick();
 f.telemetry={available:true,profiles:{[profile.id]:{httpStatus:'error'}},groups:{}};
 for(let i=0;i<3;i++){f.advance();await f.tick();}
 assert.equal(f.notifier.state.queue.length,1);assert.equal(f.notifier.state.queue[0].details.devices.length,2);assert.equal(f.notifier.state.queue[0].kind,'deviceGatewayFailed');assert.equal(f.metrics,4);
 f.store.saveClientSettings({...local,trackState:false});await f.notifier.deliver();assert.ok(!f.sent[0].text.includes('TV'));assert.match(f.sent[0].text,/Laptop/);
 f.store.saveClientSettings({...transit,trackState:false},{transit:true});await f.tick();assert.equal(f.notifier.state.queue.length,0);
}));
test('groups do not fail when one member fails, missing telemetry and absent personal route remain unknown',()=>fixture(async f=>{
 const a=f.store.importProfile({value:'socks5://one.example:1080#One'}),b=f.store.importProfile({value:'socks5://two.example:1080#Two'}),group=f.store.saveConnectionGroup(null,{name:'Group',members:[a.id,b.id]});
 f.store.addDeviceRoute({name:'Laptop',identifier:transit.ip,routeId:group.id});
 f.telemetry={available:true,profiles:{[a.id]:{httpStatus:'ok'},[b.id]:{httpStatus:'error'}},groups:{[group.id]:{selectedId:a.id}}};await f.tick();
 for(let i=0;i<3;i++){f.advance();await f.tick();}assert.equal(f.notifier.state.queue.length,0);
 f.telemetry={available:false};for(let i=0;i<4;i++){f.advance();await f.tick();}assert.equal(f.notifier.state.queue.length,0);
 assert.ok(![...f.monitor.entries.keys()].some(key=>key.startsWith('mac:'+local.mac+':route:')));
}));
test('disabled integration or category prevents all monitoring probes and stop aborts work',()=>fixture(async f=>{
 f.notifier.configure({categories:[]});await f.tick();assert.equal(f.calls,0);assert.equal(f.metrics,0);
 f.notifier.configure({categories:['devices'],enabled:false});await f.tick();assert.equal(f.calls,0);
 f.monitor.stop();await f.tick();assert.equal(f.calls,0);
}));
test('plain text messages are translated, queued payloads validated and restored disabled without runtime history',()=>fixture(async f=>{
 await new Auth(f.store.db).create({username:'admin',password:'Device backup test password'},true);
 const details={devices:[{id:'ip:192.0.2.24',name:'<b>Laptop</b>',ip:transit.ip}],routeName:'Europe'};
 f.notifier.enqueue('devices','deviceGatewayFailed','Device','device-gateway:test',details);
 for(const language of ['en','ru','zh']){const text=telegramMessage({systemName:'FreedomGate',language},f.notifier.state.queue[0]);assert.match(text,/<b>Laptop<\/b>/);assert.match(text,/Europe/);}
 f.notifier.persist();const state=telegramState(f.notifier.state,{cursor:0,now:f.notifier.now()});assert.deepEqual(state.queue[0].details,details);
 assert.equal(telegramState({...f.notifier.state,queue:[{...f.notifier.state.queue[0],details:{devices:[{id:'invalid'}]}}]},{cursor:0,now:f.notifier.now()}).queue.length,0);
 const backups=new ConfigurationBackups(f.store,{stateDir:f.dir}),snapshot=backups.capture();backups.validate(snapshot);backups.apply(snapshot);
 assert.equal(f.store.deviceTracking().length,2);const fresh=new TelegramNotifications(f.store,{stateDir:f.dir});assert.equal(fresh.status().enabled,false);assert.equal(fresh.state.queue.length,0);fresh.stop();
 delete snapshot.tables.device_tracking;backups.validate(snapshot);backups.apply(snapshot);assert.deepEqual(f.store.deviceTracking(),[]);
}));
test('selected transit devices stay listed when idle and presence cache coalesces UI reads',async()=>{
 const collect=createTransitClients(),setup={transit:{enabled:true,mode:'manual',subnets:['192.0.2.0/24']}};
 assert.equal(collect(setup,[],{available:true,paths:[]},[],[transit.ip])[0].ip,transit.ip);
 let reads=0,at=0;const read=createClientPresenceCache({now:()=>at,read:async()=>{reads++;return null;}});
 await Promise.all([read({client:{enabled:true}}),read({client:{enabled:true}})]);assert.equal(reads,1);await read({client:{enabled:true}});assert.equal(reads,1);at=5001;await read({client:{enabled:true}});assert.equal(reads,2);
});
test('ICMP probes validate numeric targets and distinguish timeout, failure and unavailable tool',async()=>{
 let calls=0;const run=async()=>{calls++;throw Object.assign(Error('No reply'),{code:1});};
 assert.equal(await probeDevice('not-an-ip',{run,platform:'linux'}),null);assert.equal(calls,0);
 assert.equal(await probeDevice(transit.ip,{run,platform:'linux'}),false);
 assert.equal(await probeDevice(transit.ip,{run:async()=>{throw Object.assign(Error('Missing tool'),{code:'ENOENT'});},platform:'linux'}),null);
});

test('monitor coalesces concurrent ticks, bounds process fanout and cancels stale settings',()=>fixture(async f=>{
 for(let i=25;i<31;i++)f.store.saveClientSettings({ip:'192.0.2.'+i,hostname:'',trackState:true},{transit:true});
 f.rows=Array.from({length:7},(_,i)=>({ip:'192.0.2.'+(24+i),transit:true,online:null}));
 let active=0,max=0,releases=[],calls=0;
 f.monitor.probe=async()=>{active++;calls++;max=Math.max(active,max);await new Promise(resolve=>releases.push(resolve));active--;return true;};
 const tick=f.tick();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,4);assert.equal(max,4);
 await f.tick();assert.equal(calls,4);
 f.notifier.configure({enabled:false});for(const release of releases)release();await tick;assert.equal(f.notifier.state.queue.length,0);assert.equal(calls,4);
}));
test('queued device events are replaced by the latest state and expire after five minutes',()=>fixture(async f=>{
 const details={devices:[{id:'ip:192.0.2.24',name:'Laptop',ip:transit.ip}],routeName:'VPN'};
 f.notifier.enqueue('devices','deviceGatewayFailed','Device','device-gateway:route',details);
 f.notifier.enqueue('devices','deviceGatewayRestored','Device','device-gateway:route',details);
 assert.equal(f.notifier.state.queue.length,1);assert.equal(f.notifier.state.queue[0].kind,'deviceGatewayRestored');
 for(let i=0;i<11;i++)f.advance();await f.notifier.deliver();assert.equal(f.sent.length,0);assert.equal(f.notifier.state.queue.length,0);
}));

test('notification telemetry mode never initiates UDP probes',async()=>{
 const profile={id:'direct',engine:'direct',enabled:true};let udp=0;
 const supervisor={state:'running',collectTelemetry:async()=>({available:true,profiles:{direct:{}},groups:{}}),gatewayLocations:{prune(){},get:()=>null},httpHealth:{get:()=>({httpStatus:'ok'})},diagnosticLocationResults:new Map(),collectUdpTelemetry:()=>{udp++;return {status:'ok'};}};
 await MihomoSupervisor.prototype.telemetry.call(supervisor,[profile],[],{includeUdp:false});assert.equal(udp,0);
 await MihomoSupervisor.prototype.telemetry.call(supervisor,[profile],[]);assert.equal(udp,1);
});

test('reenabling Telegram establishes a silent baseline instead of replaying the disabled interval',()=>fixture(async f=>{
 await f.tick();f.notifier.configure({enabled:false});f.rows=[{...local,online:false}];f.echo=false;
 for(let i=0;i<20;i++)f.advance();f.notifier.configure({enabled:true});await f.tick();assert.equal(f.notifier.state.queue.length,0);
 for(let i=0;i<3;i++){f.advance();await f.tick();}assert.equal(f.notifier.state.queue.length,0);
}));

import {vgc} from './fixtures/vgc.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Store} from '../server/store.js';import {GatewaySubscriptions} from '../server/gateway-subscriptions.js';
const vless=secret=>`vless://${secret || '00000000-0000-4000-8000-000000000001'}@proxy.example.com:443?security=none&type=xhttp&path=%2Fpath#Xray`;
const socks='socks5://user:pass@other.example.com:1080#Other';
async function fixture(action){const dir=mkdtempSync(join(tmpdir(),'fg-source-')),store=new Store(':memory:');let body=vless()+'\n'+socks,broken=false;const service=new GatewaySubscriptions(store,{stateDir:dir,fetchImpl:async()=>{if(broken)throw Error('SECRET');return new Response(body);}});try{await action({store,service,set:value=>body=value,breakFetch:()=>broken=true});}finally{service.close();store.close();rmSync(dir,{recursive:true,force:true});}}
const preview=service=>service.preview({name:'Fixture',url:'https://example.com/TOKEN',intervalHours:6});
test('Snell v6 and Sudoku v2 subscription fields survive import and refresh with stable references',()=>fixture(async({store,service,set})=>{
 const configs=[{name:'Snell v6 fixture',type:'snell',server:'proxy.example.com',port:443,version:6,psk:'fixture-PSK-at-least-12',userkey:'fixture-user',mode:'default'},{name:'Sudoku v2 fixture',type:'sudoku',server:'proxy.example.com',port:443,key:Buffer.alloc(32,5).toString('base64url'),'server-key':Buffer.alloc(32,6).toString('base64url'),'padding-rate':0.25,'udp-mode':'off',conns:2}];
 set(JSON.stringify({proxies:configs}));const p=await preview(service);assert.equal(p.records.length,2);assert.ok(!JSON.stringify(p).includes(configs[0].psk));assert.ok(!JSON.stringify(p).includes(configs[1].key));
 const source=await service.save(null,{token:p.token,selected:p.selected}),members=service.repository.get(source.id).members;configs[0].userkey='updated-user';configs[1]['padding-rate']=0.35;set(JSON.stringify({proxies:configs}));await service.refresh(source.id);
 assert.deepEqual(service.repository.get(source.id).members.map(row=>row.profileId),members.map(row=>row.profileId));const nodes=members.map(row=>JSON.parse(store.profileSnapshot(row.profileId).config.config).mihomo);assert.equal(nodes[0].userkey,'updated-user');assert.equal(nodes[1]['padding-rate'],0.35);assert.equal(nodes[1]['server-key'],configs[1]['server-key']);
}));
test('subscription preview reuses parser, selection imports disabled gateways and encrypts URL without exposing configs',()=>fixture(async({store,service})=>{
 const p=await preview(service);assert.equal(p.records.length,2);assert.ok(!JSON.stringify(p).includes('TOKEN'));assert.ok(!JSON.stringify(p).includes('00000000-'));const row=await service.save(null,{token:p.token,selected:[p.records[0].key]});assert.equal(row.count,1);assert.equal(row.configCount,2);const member=service.repository.get(row.id).members[0],profile=store.profileSnapshot(member.profileId);assert.equal(profile.config.engine,'xray');assert.equal(profile.profile.enabled,0);assert.ok(!JSON.stringify(service.list()).includes('TOKEN'));assert.ok(!store.db.prepare('SELECT value FROM gateway_subscriptions').get().value.includes('TOKEN'));assert.equal(service.details(row.id).url,'https://example.com/TOKEN');
}));
test('refresh preserves IDs, user names, switches, route links and updates credentials; row refresh affects only selected gateway',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),members=service.repository.get(source.id).members;const x=members[0].profileId,s=members[1].profileId;
 store.updateProfile(x,{name:'My name',enabled:true});const rule=store.addRouteGroup({name:'Sites',entries:['example.org'],routeId:x});const beforeS=store.profileSnapshot(s);
 set(vless('00000000-0000-4000-8000-000000000002'));await service.refresh(source.id,{profileId:x});assert.equal(store.profileSnapshot(x).profile.name,'My name');assert.equal(store.profileSnapshot(x).profile.enabled,1);assert.ok(store.profileSnapshot(x).config.config.includes('000000000002'));assert.equal(store.routeGroup(rule.id).routeId,x);assert.deepEqual(store.profileSnapshot(s),beforeS);
 await service.refresh(source.id);assert.equal(store.profileSnapshot(s).profile.enabled,0);assert.equal(service.repository.get(source.id).members[1].missing,true);service.remove(source.id);assert.ok(store.profileSnapshot(x));assert.equal(service.membership().size,0);
}));
test('download/parse/apply failures preserve last working membership and configs; missing nodes are disabled',()=>fixture(async({store,service,set,breakFetch})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),before=store.profiles().map(p=>store.profileSnapshot(p.id)),members=service.repository.get(source.id).members;
 set('invalid');await assert.rejects(service.refresh(source.id));assert.deepEqual(store.profiles().map(p=>store.profileSnapshot(p.id)),before);
 set(vless('00000000-0000-4000-8000-000000000002')+'\n'+socks);service.apply=async()=>{throw Error('apply');};await assert.rejects(service.refresh(source.id));assert.deepEqual(store.profiles().map(p=>store.profileSnapshot(p.id)),before);assert.deepEqual(service.repository.get(source.id).members,members);
 breakFetch();await assert.rejects(service.refresh(source.id));assert.ok(!JSON.stringify(service.list()).includes('SECRET'));
}));
test('subscription validation rejects invalid selections/duplicates/expired previews and refresh scheduling respects disabled sources',()=>fixture(async({service,set})=>{
 const p=await preview(service);await assert.rejects(service.save(null,{token:p.token,selected:['unknown']}));service.previews.get(p.token).expires=0;await assert.rejects(service.save(null,{token:p.token,selected:p.selected}),/again/);set(vless()+'\n'+vless());await assert.rejects(preview(service),/duplicate/);
 set(vless());const valid=await service.preview({name:'No auto',url:'https://example.com',enabled:false}),source=await service.save(null,{token:valid.token,selected:valid.selected});let calls=0;service.refresh=async()=>calls++;const row=service.repository.get(source.id);row.nextAt='2000-01-01T00:00:00Z';service.repository.save(row);await service.tick();assert.equal(calls,0);row.enabled=true;service.repository.save(row);await service.tick();assert.equal(calls,1);
}));
test('subscription format detection supports Base64 mixed links, mihomo YAML/JSON and native WireGuard through existing importer',()=>fixture(async({service,set})=>{
 const ss='ss://'+Buffer.from('chacha20-ietf-poly1305:fixture-password').toString('base64')+'@ss.example.com:443#Outline';
 set(Buffer.from(vless()+'\n'+ss+'\n'+socks+'\ntrojan://password@trojan.example.com:443#Trojan').toString('base64'));let rows=await service.download('https://example.com');assert.deepEqual(rows.map(r=>r.snapshot.config.engine),['xray','outline','socks5','mihomo']);
 for(const text of ['proxies:\n  - name: YAML\n    type: socks5\n    server: yaml.example.com\n    port: 1080',JSON.stringify({proxies:[{name:'JSON',type:'http',server:'json.example.com',port:443}]})]){set(text);rows=await service.download('https://example.com');assert.equal(rows.length,1);assert.equal(rows[0].snapshot.config.engine,'mihomo');}
 const key=Buffer.alloc(32,1).toString('base64');set(`[Interface]\nPrivateKey = ${key}\nAddress = 10.2.0.2/32\n[Peer]\nPublicKey = ${key}\nAllowedIPs = 0.0.0.0/0\nEndpoint = wg.example.com:51820`);rows=await service.download('https://example.com');assert.equal(rows[0].snapshot.profile.protocol,'wireguard');
}));
test('shutdown aborts in-flight downloads and awaits cleanup without late writes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-source-close-')),store=new Store(':memory:');let started;const ready=new Promise(r=>started=r);const service=new GatewaySubscriptions(store,{stateDir:dir,fetchImpl:async(url,{signal})=>{started();return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}});
 try{const promise=preview(service);await ready;const closed=service.close();await assert.rejects(promise);await closed;assert.equal(service.tasks.size,0);assert.deepEqual(service.list(),[]);await assert.rejects(preview(service),/shutting down/);}finally{await service.close();store.close();rmSync(dir,{recursive:true,force:true});}
});
const configuration=details=>({name:details.name,url:details.url,enabled:details.enabled,intervalHours:details.intervalHours,states:details.records.map(row=>({key:row.key,enabled:row.enabled}))});
test('subscription settings expose all configs, enable new/existing nodes and preserve live manual edits',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:[p.records[0].key]});let details=service.details(source.id);assert.equal(details.records.length,2);assert.ok(details.records.every(row=>!row.enabled));let input=configuration(details);input.states=input.states.map(row=>({...row,enabled:true}));await service.configure(source.id,input);details=service.details(source.id);assert.equal(details.records.filter(row=>row.enabled).length,2);const id=details.records[0].profileId;
 store.updateProfile(id,{value:vless('00000000-0000-4000-8000-000000000009'),name:'Custom'});input=configuration(service.details(source.id));input.intervalHours=12;await service.configure(source.id,input);assert.ok(store.profileSnapshot(id).config.config.includes('000000000009'));assert.equal(store.profileSnapshot(id).profile.name,'Custom');assert.equal(service.details(source.id).intervalHours,12);
}));
test('disabling a used subscribed config needs explicit confirmation and preserves routing references',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected});let input=configuration(service.details(source.id));input.states[0].enabled=true;await service.configure(source.id,input);const id=service.details(source.id).records[0].profileId;const route=store.addRouteGroup({name:'Used route',entries:['example.org'],routeId:id});const group=store.saveConnectionGroup(null,{name:'Used group',members:[id]});const dependent=store.importProfile({value:'socks5://dep.example.com:1080#Dependent'});store.updateProfile(dependent.id,{gatewayId:id});
 let details=service.details(source.id);assert.equal(details.records[0].inUse,true);assert.ok(details.records[0].usage.routes.includes('Used route'));assert.ok(details.records[0].usage.groups.includes(group.name));assert.ok(details.records[0].usage.gateways.includes('Dependent'));input=configuration(details);input.states[0].enabled=false;
 await assert.rejects(service.configure(source.id,input),error=>error.status===409 && error.code==='gateway-disable-confirmation-required' && error.inUse[0].profileId===id);assert.equal(store.profileSnapshot(id).profile.enabled,1);
 await service.configure(source.id,{...input,confirmDisable:[id]});assert.equal(store.profileSnapshot(id).profile.enabled,0);assert.equal(store.routeGroup(route.id).routeId,id);assert.equal(store.profileSnapshot(dependent.id).profile.gateway_id,id);
}));
test('settings read old sources offline and reject stale usage on save; failed applies roll back switches and settings',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:[p.records[0].key]});const legacy=service.repository.get(source.id);delete legacy.secrets.records;service.repository.save(legacy);service.fetchImpl=async()=>{throw Error('must not download settings');};let details=service.details(source.id);assert.equal(details.records.length,1);let input=configuration(details);input.states[0].enabled=true;await service.configure(source.id,input);details=service.details(source.id);assert.equal(details.recordsComplete,false,'saving legacy settings must not claim the selected subset is the full provider list');input=configuration(details);input.states[0].enabled=false;store.addRouteGroup({name:'New usage',entries:['example.net'],routeId:details.records[0].profileId});await assert.rejects(service.configure(source.id,input),error=>error.code==='gateway-disable-confirmation-required');
 input.confirmDisable=[details.records[0].profileId];input.name='Changed';service.apply=async()=>{throw Error('apply failed');};await assert.rejects(service.configure(source.id,input));assert.equal(service.details(source.id).name,'Fixture');assert.equal(service.details(source.id).records[0].enabled,true);
}));
test('subscription usage includes routes and groups reached through nested parents',()=>fixture(async({store,service})=>{
 const profile=store.importProfile({value:socks}),child=store.saveConnectionGroup(null,{name:'Europa',members:[profile.id]}),parent=store.saveConnectionGroup(null,{name:'VPN',members:[child.id]});store.addRouteGroup({name:'Nested route',entries:['example.org'],routeId:parent.id});const usage=service.usage(profile.id);assert.deepEqual(new Set(usage.groups),new Set(['Europa','VPN']));assert.deepEqual(usage.routes,['Nested route']);
}));
test('provider endpoint rotation updates existing IDs, routes, groups, switches and custom names',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),member=service.repository.get(source.id).members[0],id=member.profileId;
 store.updateProfile(id,{name:'My gateway',enabled:true});const rule=store.addRouteGroup({name:'Sites',entries:['example.org'],routeId:id}),group=store.saveConnectionGroup(null,{name:'VPN',members:[id]});
 set(vless().replace('proxy.example.com:443','rotated.example.com:8443').replace('%2Fpath','%2Fnew')+'\n'+socks);await service.refresh(source.id);
 const snapshot=store.profileSnapshot(id),saved=service.repository.get(source.id);assert.ok(snapshot.config.config.includes('rotated.example.com'));assert.equal(snapshot.profile.name,'My gateway');assert.equal(snapshot.profile.enabled,1);assert.equal(saved.members[0].key,member.key);assert.equal(saved.members[0].missing,false);assert.equal(store.routeGroup(rule.id).routeId,id);assert.deepEqual(store.connectionGroups().find(g=>g.id===group.id).members,[id]);assert.equal(saved.members.length,2);
}));
test('cached rotation repair preserves manual switches and does not invent ambiguous matches',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:[p.records[0].key]}),row=service.repository.get(source.id),id=row.members[0].profileId;
 set(vless().replace('proxy.example.com','new.example.com'));row.secrets.records=await service.download(row.secrets.url);row.members[0].missing=true;service.repository.save(row);
 await service.sync(row,service.cachedRecords(row),{downloaded:false});assert.equal(service.membership().get(id).subscriptionMissing,false);assert.equal(store.profileSnapshot(id).profile.enabled,0);assert.ok(store.profileSnapshot(id).config.config.includes('new.example.com'));
 set(vless().replace('proxy.example.com','first.example.com')+'\n'+vless().replace('proxy.example.com','second.example.com'));await service.refresh(source.id);assert.equal(service.membership().get(id).subscriptionMissing,true);assert.ok(store.profileSnapshot(id).config.config.includes('new.example.com'));
}));
test('rotation apply failure restores old configs and subscription membership',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),before=service.repository.get(source.id),snapshots=before.members.map(m=>store.profileSnapshot(m.profileId));
 set(vless().replace('proxy.example.com','rotated.example.com')+'\n'+socks);service.apply=async()=>{throw Error('apply failed');};await assert.rejects(service.refresh(source.id));assert.deepEqual(before.members,service.repository.get(source.id).members);assert.deepEqual(snapshots,before.members.map(m=>store.profileSnapshot(m.profileId)));
}));
test('provider rename and reorder retain gateway IDs, nested groups, routes, wrapping and enabled state',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),before=service.repository.get(source.id),id=before.members[0].profileId,other=before.members[1].profileId;
 store.updateProfile(id,{enabled:true,gatewayId:other});const child=store.saveConnectionGroup(null,{name:'Europe',members:[id]}),parent=store.saveConnectionGroup(null,{name:'VPN',members:[child.id]});const route=store.addRouteGroup({name:'Sites',entries:['example.org'],routeId:parent.id}),device=store.addDeviceRoute({name:'Phone',identifier:'192.0.2.20',routeId:id});
 set(socks.replace('#Other','#New%20other')+'\n'+vless().replace('#Xray','#New%20Xray'));
 await service.refresh(source.id);
 const current=store.profileSnapshot(id).profile;assert.equal(current.name,'New Xray');assert.equal(current.enabled,1);assert.equal(current.gateway_id,other);assert.equal(store.profileSnapshot(other).profile.name,'New other');
 assert.deepEqual(store.connectionGroups().find(g=>g.id===child.id).members,[id]);assert.deepEqual(store.connectionGroups().find(g=>g.id===parent.id).members,[child.id]);assert.equal(store.routeGroup(route.id).routeId,parent.id);assert.equal(store.deviceRoutes().find(d=>d.id===device.id).routeId,id);
 assert.deepEqual(service.repository.get(source.id).members.map(m=>m.profileId),before.members.map(m=>m.profileId));assert.ok(service.repository.get(source.id).members.every(m=>!m.missing));
 // Repeated download and later credential rotation still use the renamed identity.
 set(vless('00000000-0000-4000-8000-000000000002').replace('#Xray','#New%20Xray')+'\n'+socks.replace('#Other','#New%20other'));await service.refresh(source.id);assert.ok(store.profileSnapshot(id).config.config.includes('000000000002'));assert.equal(service.repository.get(source.id).members.length,2);
}));
test('rename matching compares complete credentials and transport, never guesses ambiguous connections',()=>fixture(async({store,service,set})=>{
 set(socks);const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 for(const body of [socks.replace('pass','changed').replace('#Other','#Renamed'),socks.replace('1080','1081').replace('#Other','#Renamed'),socks.replace('#Other','#First')+'\n'+socks.replace('#Other','#Second')]){
  set(body);await service.refresh(source.id);assert.equal(service.membership().get(id).subscriptionMissing,true);assert.equal(store.profileSnapshot(id).profile.name,'Other');
 }
 set(socks.replace('#Other','#Renamed'));await service.refresh(source.id);assert.equal(service.membership().get(id).subscriptionMissing,false);assert.equal(store.profileSnapshot(id).profile.name,'Renamed');assert.equal(store.profileSnapshot(id).profile.enabled,0);
}));
test('identical aliases remain ambiguous after renaming; exact matches reserve their profile IDs',()=>fixture(async({store,service,set})=>{
 set(socks+'\n'+socks.replace('#Other','#Alias'));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),before=service.repository.get(source.id),ids=before.members.map(m=>m.profileId);
 set(socks+'\n'+socks.replace('#Other','#Renamed%20alias'));await service.refresh(source.id);
 assert.equal(service.membership().get(ids[0]).subscriptionMissing,false);assert.equal(service.membership().get(ids[1]).subscriptionMissing,true);
 assert.equal(store.profileSnapshot(ids[0]).profile.name,'Other');assert.equal(store.profileSnapshot(ids[1]).profile.name,'Alias');
}));
test('renamed native JSON is compared independent of object key order',()=>fixture(async({store,service,set})=>{
 set(JSON.stringify({proxies:[{name:'Old',type:'socks5',server:'proxy.example.com',port:1080,username:'user',password:'secret'}]}));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 set(JSON.stringify({proxies:[{password:'secret',port:1080,name:'New',server:'proxy.example.com',username:'user',type:'socks5'}]}));await service.refresh(source.id);assert.equal(store.profileSnapshot(id).profile.name,'New');assert.equal(service.membership().get(id).subscriptionMissing,false);
}));

const flagged=(name,host)=>socks.replace('other.example.com',host).replace('#Other','#'+encodeURIComponent(name));
test('replacement probes actual exit country, keeps subscription order and preserves routing links',()=>fixture(async({store,service,set})=>{
 set(flagged('🇺🇸 Old','old.example.com')+'\n'+socks);const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),before=service.repository.get(source.id),id=before.members[0].profileId,outer=before.members[1].profileId;
 store.updateProfile(id,{enabled:true,gatewayId:outer});const group=store.saveConnectionGroup(null,{name:'USA',members:[id]}),route=store.addRouteGroup({name:'Sites',entries:['example.org'],routeId:id});const seen=[];
 service.probeLocation=async snapshot=>{seen.push(snapshot.profile.name);if(snapshot.profile.name.includes('Broken'))throw Error('Unavailable');if(snapshot.profile.name.includes('First US'))await new Promise(r=>setTimeout(r,15));return {countryCode:snapshot.profile.name.includes('US')?'US':'DE'};};
 set([flagged('🇺🇸 Wrong label','de.example.com'),flagged('Broken US','broken.example.com'),flagged('First US','first.example.com'),flagged('Second US','second.example.com'),socks].join('\n'));await service.refresh(source.id);
 const current=store.profileSnapshot(id);assert.equal(current.profile.name,'First US');assert.ok(current.config.config.includes('first.example.com'));assert.equal(current.profile.enabled,1);assert.equal(current.profile.gateway_id,outer);assert.deepEqual(store.connectionGroups().find(g=>g.id===group.id).members,[id]);assert.equal(store.routeGroup(route.id).routeId,id);assert.equal(service.membership().get(id).subscriptionMissing,false);assert.deepEqual(new Set(seen),new Set(['🇺🇸 Wrong label','Broken US','First US','Second US']));
 const row=service.repository.get(source.id);assert.equal(row.members[0].key,before.members[0].key);assert.equal(row.secrets.records.find(r=>r.key===before.members[0].key).location.countryCode,'US');
}));
test('confirmed old country overrides its label; unmatched countries use the first working server once',()=>fixture(async({store,service,set})=>{
 set(flagged('🇺🇸 Old A','a.example.com')+'\n'+flagged('🇺🇸 Old B','b.example.com')+'\n'+flagged('🇺🇸 Old C','c.example.com'));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),ids=service.repository.get(source.id).members.map(m=>m.profileId);
 service.knownLocation=id=>id===ids[0]?{countryCode:'DE'}:null;service.probeLocation=async snapshot=>({countryCode:snapshot.profile.name==='Germany'?'DE':'FR'});
 set(flagged('France','fr.example.com')+'\n'+flagged('Germany','de.example.com'));await service.refresh(source.id);assert.equal(store.profileSnapshot(ids[0]).profile.name,'Germany');assert.equal(store.profileSnapshot(ids[1]).profile.name,'France');assert.equal(service.membership().get(ids[2]).subscriptionMissing,true);assert.equal(new Set(service.repository.get(source.id).members.map(m=>m.key)).size,3);
}));
test('unavailable geolocation does not replace a missing server; cancellation and apply failure preserve configs',()=>fixture(async({store,service,set})=>{
 set(flagged('🇺🇸 Old','old.example.com'));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId,before=store.profileSnapshot(id);
 set(flagged('US','new.example.com'));service.probeLocation=async()=>{throw Error('Unavailable');};await service.refresh(source.id);assert.equal(service.membership().get(id).subscriptionMissing,true);assert.equal(store.profileSnapshot(id).config.config,before.config.config);
 service.probeLocation=async()=>({countryCode:'US'});service.apply=async()=>{throw Error('Fixture apply failure');};await assert.rejects(service.refresh(source.id));assert.equal(store.profileSnapshot(id).config.config,before.config.config);assert.equal(service.membership().get(id).subscriptionMissing,true);
 const controller=new AbortController();controller.abort();service.apply=async()=>{};await assert.rejects(service.refresh(source.id,{signal:controller.signal}),/cancelled/);assert.equal(store.profileSnapshot(id).config.config,before.config.config);
 await service.refresh(source.id,{profileId:id});assert.equal(service.membership().get(id).subscriptionMissing,false);assert.equal(store.profileSnapshot(id).profile.enabled,0);
}));
test('new subscription probes all records, stores countries, and exact matches beat country replacements',()=>fixture(async({store,service,set})=>{
 const calls=[];service.probeLocation=async snapshot=>{calls.push(snapshot.profile.name);return {countryCode:'US'};};set(flagged('🇺🇸 First','first.example.com')+'\n'+flagged('🇺🇸 Exact','exact.example.com'));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),before=service.repository.get(source.id),ids=before.members.map(m=>m.profileId);assert.equal(calls.length,2);assert.ok(before.secrets.records.every(r=>r.location.countryCode==='US'));calls.length=0;
 set(flagged('🇺🇸 Exact renamed','exact.example.com')+'\n'+flagged('🇺🇸 Replacement','replacement.example.com'));await service.refresh(source.id);assert.deepEqual(calls,['🇺🇸 Replacement']);assert.equal(store.profileSnapshot(ids[0]).profile.name,'🇺🇸 Replacement');assert.equal(store.profileSnapshot(ids[1]).profile.name,'🇺🇸 Exact renamed');
}));
test('confirmed ISO country survives portable restore and language changes in provider labels',()=>fixture(async({store,service,set})=>{
 const {ConfigurationBackups,encryptConfiguration,decryptConfiguration,generateBackupSecret}=await import('../server/configuration-backup.js');const {Auth}=await import('../server/auth.js');await new Auth(store.db).create({username:'admin',password:'Fixture password 12345'},true);
 service.probeLocation=async()=>({countryCode:'US'});set(flagged('美国 · Old','old.example.com'));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 const sourceDir=service.repository.stateDir,backups=new ConfigurationBackups(store,{stateDir:sourceDir,present:v=>v}),secret=generateBackupSecret(),file=await encryptConfiguration(backups.capture(),secret),dir=mkdtempSync(join(tmpdir(),'fg-restored-location-')),target=new Store(':memory:');new Auth(target.db);
 try{const restore=new ConfigurationBackups(target,{stateDir:dir,present:v=>v});restore.apply(restore.validate(await decryptConfiguration(file,secret)));const restored=new GatewaySubscriptions(target,{stateDir:dir,fetchImpl:async()=>new Response(flagged('Deutschland','de.example.com')+'\n'+flagged('United States · New','us.example.com')),probeLocation:async s=>({countryCode:s.profile.name==='Deutschland'?'DE':'US'})});
 try{assert.equal(restored.repository.get(source.id).secrets.records[0].location.countryCode,'US');await restored.refresh(source.id);assert.equal(target.profileSnapshot(id).profile.name,'United States · New');assert.ok(target.profileSnapshot(id).config.config.includes('us.example.com'));}finally{await restored.close();}
 }finally{target.close();rmSync(dir,{recursive:true,force:true});}
}));

test('gateway deletion rolls back its config and exact encrypted subscription on apply failure',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 store.updateProfile(id,{enabled:true});const before=store.profileSnapshot(id),envelope=store.db.prepare('SELECT value FROM gateway_subscriptions WHERE id=?').get(source.id).value;
 let calls=0;service.apply=async()=>{if(++calls===1)throw Error('Fixture apply failed.');};
 await assert.rejects(service.removeGateway(id),/Fixture apply failed/);
 assert.equal(calls,2);assert.deepEqual(store.profileSnapshot(id),before);assert.equal(store.db.prepare('SELECT value FROM gateway_subscriptions WHERE id=?').get(source.id).value,envelope);
 await service.removeGateway(id);assert.equal(store.profileSnapshot(id),null);assert.ok(!service.repository.get(source.id).members.some(m=>m.profileId===id));
 assert.equal(await service.removeGateway(id),false);assert.equal(calls,3);
}));
test('gateway deletion serializes with edits and protects references and subscription locks',()=>fixture(async({store,service})=>{
 const {InlineChanges}=await import('../server/inline-changes.js'),queue=new InlineChanges(async()=>{});
 const node=store.importProfile({name:'Standalone',value:socks});let release;const barrier=queue.enqueue(()=>new Promise(resolve=>{release=resolve;}));await Promise.resolve();
 service.serialize=fn=>queue.enqueue(fn);let applied=0;service.apply=async()=>{applied++;throw Error('Fixture failure.');};
 const edited=queue.enqueue(()=>store.updateProfile(node.id,{name:'Edited before deletion'})),deleting=service.removeGateway(node.id);release();await barrier;await edited;await assert.rejects(deleting,/Could not restore routing/);assert.equal(store.profileSnapshot(node.id).profile.name,'Edited before deletion');assert.equal(applied,2);
 const rule=store.addRouteGroup({name:'Protected',entries:['example.org'],routeId:node.id});await assert.rejects(service.removeGateway(node.id),/used by routes/);assert.equal(applied,2);store.removeRouteGroup(rule.id);
 const p=await preview(service);service.apply=async()=>{};const source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 service.busy.add(source.id);await assert.rejects(service.removeGateway(id),/already updating/);assert.ok(store.profileSnapshot(id));service.busy.delete(source.id);queue.close();
}));
test('subscription cannot disappear during a pending gateway deletion and locks are released',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 let release,started;const ready=new Promise(resolve=>{started=resolve;});service.apply=()=>new Promise(resolve=>{release=resolve;started();});
 const removal=service.removeGateway(id);await ready;assert.throws(()=>service.remove(source.id),/already updating/);release();assert.equal(await removal,true);assert.equal(service.busy.has(source.id),false);service.remove(source.id);assert.equal(service.list().length,0);
}));


test('cancelled and invalid previews release reserved slots before retrying',()=>fixture(async({service})=>{
 for(let index=0;index<22;index++){
  const controller=new AbortController();service.probeLocation=async()=>{controller.abort();throw Error('Cancelled fixture probe');};
  await assert.rejects(service.preview({name:'Fixture',url:'https://example.com/TOKEN'},{signal:controller.signal}));assert.equal(service.previews.size,0);
 }
 service.probeLocation=null;
 await assert.rejects(service.preview({id:'missing-source',name:'Fixture',url:'https://example.com/TOKEN'}),/Subscription not found/);assert.equal(service.previews.size,0);
 assert.ok((await preview(service)).token);assert.equal(service.previews.size,1);
}));

test('shutdown during location preview cannot publish a late token',()=>fixture(async({service})=>{
 let started,release;const ready=new Promise(resolve=>started=resolve),waiting=new Promise(resolve=>release=resolve);service.probeLocation=async()=>{started();await waiting;return {countryCode:'US'};};
 const pending=preview(service);await ready;const closed=service.close();release();await assert.rejects(pending);await closed;assert.equal(service.previews.size,0);
}));

test('subscription observer failure cannot undo a successfully applied update',()=>fixture(async({service,store,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;service.onChange=()=>{throw Error('Observer failure');};set(vless().replace('proxy.example.com','updated.example.com'));await service.refresh(source.id);assert.ok(store.profileSnapshot(id).config.config.includes('updated.example.com'));assert.equal(service.repository.get(source.id).error,null);
}));

function trackRefreshWork(service){
 const calls={applies:0,writes:0,validations:0,downloads:0,events:[]},write=service.writeSnapshot.bind(service),fetch=service.fetchImpl;
 service.apply=async()=>{calls.applies++;};service.validate=async()=>{calls.validations++;};
 service.writeSnapshot=snapshot=>{calls.writes++;return write(snapshot);};
 service.fetchImpl=(...args)=>{calls.downloads++;return fetch(...args);};service.onRefresh=event=>{calls.events.push(event);};return calls;
}
test('manual unchanged refresh keeps live bytes, disabled states, wrappers and route bindings without validation or apply',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),ids=service.repository.get(source.id).members.map(m=>m.profileId);
 const wrapper=store.importProfile({value:'socks5://wrapper.example.com:1080#Wrapper'});store.updateProfile(wrapper.id,{enabled:true});store.updateProfile(ids[0],{enabled:true,gatewayId:wrapper.id});
 const group=store.saveConnectionGroup(null,{name:'Group',members:ids}),route=store.addRouteGroup({name:'Sites',entries:['example.org'],routeId:ids[0]});
 const snapshots=ids.map(id=>store.profileSnapshot(id)),calls=trackRefreshWork(service);
 const row=service.repository.get(source.id);row.error='Previous download failed';service.repository.save(row);const now=Date.now()+10000;service.now=()=>now;
 const result=await service.refresh(source.id);assert.equal(result.changed,false);assert.equal(calls.downloads,1);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.equal(calls.validations,0);
 assert.deepEqual(ids.map(id=>store.profileSnapshot(id)),snapshots);assert.deepEqual(store.connectionGroups().find(g=>g.id===group.id).members,ids);assert.equal(store.routeGroup(route.id).routeId,ids[0]);
 const saved=service.repository.get(source.id);assert.equal(saved.error,null);assert.equal(saved.updatedAt,new Date(now).toISOString());assert.equal(saved.nextAt,new Date(now+6*3600000).toISOString());assert.deepEqual(calls.events.map(e=>[e.reason,e.phase,e.changed]),[['manual','started',undefined],['manual','completed',false]]);
}));
test('scheduled unchanged refresh advances its deadline without rewriting or applying configurations',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),row=service.repository.get(source.id),now=Date.parse(row.nextAt)+1;service.now=()=>now;
 const before=row.members.map(m=>store.profileSnapshot(m.profileId)),calls=trackRefreshWork(service);
 await service.tick();assert.equal(calls.downloads,1);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.equal(calls.validations,0);assert.deepEqual(service.repository.get(source.id).members.map(m=>store.profileSnapshot(m.profileId)),before);
 assert.equal(service.repository.get(source.id).nextAt,new Date(now+6*3600000).toISOString());assert.equal(calls.events.at(-1).reason,'scheduled');assert.equal(calls.events.at(-1).changed,false);
 await service.tick();assert.equal(calls.downloads,1,'unchanged response must still postpone the next scheduled download');
}));
test('server order and link whitespace alone do not trigger subscription reapply',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),members=service.repository.get(source.id).members,before=members.map(m=>store.profileSnapshot(m.profileId)),calls=trackRefreshWork(service);
 set('\n'+socks+'\n\n'+vless()+'\n');assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.deepEqual(service.repository.get(source.id).members,members);assert.deepEqual(members.map(m=>store.profileSnapshot(m.profileId)),before);
}));
test('JSON formatting and property order retain exact live config bytes on manual refresh',()=>fixture(async({store,service,set})=>{
 const proxy={name:'JSON',type:'socks5',server:'json.example.com',port:1080,username:'fixture',password:'fixture-password'};
 set(JSON.stringify({proxies:[proxy]}));const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId,before=store.profileSnapshot(id),calls=trackRefreshWork(service);
 set(JSON.stringify({proxies:[Object.fromEntries(Object.entries(proxy).reverse())]},null,2));assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.equal(calls.validations,0);assert.deepEqual(store.profileSnapshot(id),before);
}));
test('credential changes apply once and repeated identical downloads become no-ops',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId,calls=trackRefreshWork(service);
 set(vless('00000000-0000-4000-8000-000000000002')+'\n'+socks);assert.equal((await service.refresh(source.id)).changed,true);assert.equal(calls.applies,1);assert.ok(calls.validations>0);assert.ok(store.profileSnapshot(id).config.config.includes('000000000002'));
 const after=store.profileSnapshot(id),writes=calls.writes,validations=calls.validations;assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,1);assert.equal(calls.writes,writes);assert.equal(calls.validations,validations);assert.deepEqual(store.profileSnapshot(id),after);
}));
test('an unchanged row refresh caches another changed row without hiding its pending full update',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),ids=service.repository.get(source.id).members.map(m=>m.profileId),before=store.profileSnapshot(ids[1]),calls=trackRefreshWork(service);
 set(vless()+'\n'+socks.replace(':pass@',':updated@'));assert.equal((await service.refresh(source.id,{profileId:ids[0]})).changed,false);assert.equal(calls.applies,0);assert.equal(calls.validations,0);assert.deepEqual(store.profileSnapshot(ids[1]),before);
 assert.ok(service.repository.get(source.id).secrets.records.find(r=>r.label==='Other').snapshot.config.config.includes('updated'));
 assert.equal((await service.refresh(source.id)).changed,true);assert.equal(calls.applies,1);assert.ok(store.profileSnapshot(ids[1]).config.config.includes('updated'));assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,1);
}));
test('unselected subscription records can change without applying existing gateways',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:[p.records[0].key]}),id=service.repository.get(source.id).members[0].profileId,before=store.profileSnapshot(id),calls=trackRefreshWork(service);
 set(vless()+'\n'+socks.replace('other.example.com','new.example.com')+'\nsocks5://added.example.com:1080#New');const result=await service.refresh(source.id);
 assert.equal(result.changed,false);assert.equal(result.configCount,3);assert.equal(result.count,1);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.deepEqual(store.profileSnapshot(id),before);
}));
test('missing and returning records apply once each while preserving user-disabled state',()=>fixture(async({store,service,set})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;store.updateProfile(id,{enabled:true});const calls=trackRefreshWork(service);
 set(socks);assert.equal((await service.refresh(source.id)).changed,true);assert.equal(calls.applies,1);assert.equal(store.profileSnapshot(id).profile.enabled,0);assert.equal(service.membership().get(id).subscriptionMissing,true);
 assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,1);
 set(vless()+'\n'+socks);assert.equal((await service.refresh(source.id)).changed,true);assert.equal(calls.applies,2);assert.equal(store.profileSnapshot(id).profile.enabled,0);assert.equal(service.membership().get(id).subscriptionMissing,false);
 assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,2);
}));
test('refresh compares live config with the provider even when the downloaded cache has not changed',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 store.updateProfile(id,{value:vless('00000000-0000-4000-8000-000000000002')});const calls=trackRefreshWork(service);
 assert.equal((await service.refresh(source.id)).changed,true);assert.equal(calls.applies,1);assert.ok(store.profileSnapshot(id).config.config.includes('000000000001'));assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,1);
}));
test('legacy subscriptions without a downloaded-record cache acquire it without reapplying unchanged live configs',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),row=service.repository.get(source.id),before=row.members.map(m=>store.profileSnapshot(m.profileId));delete row.secrets.records;delete row.secrets.recordsComplete;service.repository.save(row);const calls=trackRefreshWork(service);
 assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.equal(calls.validations,0);assert.equal(service.repository.get(source.id).secrets.recordsComplete,true);assert.deepEqual(service.repository.get(source.id).members.map(m=>store.profileSnapshot(m.profileId)),before);
}));
test('unchanged refresh metadata failure restores bookkeeping without applying routing',()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),members=service.repository.get(source.id).members,before=members.map(m=>store.profileSnapshot(m.profileId)),calls=trackRefreshWork(service),save=service.repository.save.bind(service.repository);let failed=false;
 service.repository.save=row=>{if(!failed){failed=true;throw Error('Fixture bookkeeping write failed');}return save(row);};
 await assert.rejects(service.refresh(source.id),/bookkeeping write failed/);assert.equal(calls.applies,0);assert.equal(calls.writes,0);assert.equal(calls.validations,0);assert.deepEqual(members.map(m=>store.profileSnapshot(m.profileId)),before);assert.deepEqual(service.repository.get(source.id).members,members);assert.ok(service.repository.get(source.id).error);assert.equal(service.busy.size,0);
}));
for(const damage of ['missing','invalid'])test(`refresh can repair a ${damage} live config instead of failing its new comparison`,()=>fixture(async({store,service})=>{
 const p=await preview(service),source=await service.save(null,{token:p.token,selected:p.selected}),id=service.repository.get(source.id).members[0].profileId;
 if(damage==='missing')store.db.prepare('DELETE FROM profile_configs WHERE profile_id=?').run(id);else store.db.prepare('UPDATE profile_configs SET config=? WHERE profile_id=?').run('invalid JSON',id);
 const calls=trackRefreshWork(service);assert.equal((await service.refresh(source.id)).changed,true);assert.equal(calls.applies,1);assert.ok(store.profileSnapshot(id).config.config.includes('000000000001'));assert.equal((await service.refresh(source.id)).changed,false);assert.equal(calls.applies,1);
}));
test('three-hour subscriptions retain the interval across settings and schedule unchanged checks at three hours',()=>fixture(async({service})=>{
 let now=Date.now();service.now=()=>now;
 const p=await service.preview({name:'Three hours',url:'https://example.com/subscription',intervalHours:3}),source=await service.save(null,{token:p.token,selected:p.selected});
 assert.equal(service.details(source.id).intervalHours,3);assert.equal(service.repository.get(source.id).nextAt,new Date(now+3*3600000).toISOString());
 await service.configure(source.id,{...configuration(service.details(source.id)),intervalHours:6});assert.equal(service.details(source.id).intervalHours,6);
 await service.configure(source.id,{...configuration(service.details(source.id)),intervalHours:3});assert.equal(service.details(source.id).intervalHours,3);
 const calls=trackRefreshWork(service);now+=3*3600000-1;await service.tick();assert.equal(calls.downloads,0);now+=1;await service.tick();assert.equal(calls.downloads,1);assert.equal(calls.applies,0);assert.equal(service.repository.get(source.id).nextAt,new Date(now+3*3600000).toISOString());
}));

test('a downloaded VGC body imports three ordinary records and refreshes without duplicating them',()=>fixture(async({store,service,set})=>{
 set(vgc());const p=await preview(service);assert.equal(p.records.length,3);
 const source=await service.save(null,{token:p.token,selected:p.selected});
 const before=service.repository.get(source.id).members.map(row=>row.profileId);
 await service.refresh(source.id);assert.deepEqual(service.repository.get(source.id).members.map(row=>row.profileId),before);
 assert.ok(before.every(id=>store.profileSnapshot(id)));
}));

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parse} from 'yaml';
import {Store} from '../server/store.js';
import {configRecords} from '../shared/gateway-config.js';
import {normalizeMihomoProxy,parseMihomoLink,mihomoDraft,mihomoFromDraft} from '../shared/mihomo-proxy.js';
import {profileLinkName} from '../shared/profile-name.js';
import {gatewayPeer} from '../server/endpoint-diagnostics.js';
import {MihomoSupervisor} from '../server/mihomo.js';
import {nativeMihomoConfig} from './native-mihomo-config.mjs';
import {GatewaySubscriptions} from '../server/gateway-subscriptions.js';
const proxy={type:'naive',server:'proxy.example.com',port:443,username:'user',password:'fixture-secret'};
const link='naive+https://user:p%40ss%3Aword@[2001:db8::1]:8443?sni=proxy.example.com#'+encodeURIComponent('Naive Токио');

test('Naive share links, YAML/JSON, editor and Base64 lists preserve transport, credentials and labels',()=>{
 const p=parseMihomoLink(link);assert.equal(p.type,'naive');assert.equal(p.protocol,'https');assert.equal(p.port,8443);assert.equal(p.server,'2001:db8::1');assert.equal(p.password,'p@ss:word');assert.equal(p.sni,'proxy.example.com');assert.equal(p.udp,false);assert.equal(profileLinkName(link),'Naive Токио');
 for(const protocol of ['https','http','quic'])assert.equal(parseMihomoLink('naive+'+protocol+'://user:pass@proxy.example.com').protocol,protocol);
 assert.equal(configRecords(Buffer.from(link+'\nnaive+quic://user:pass@proxy.example.com').toString('base64')).length,2);
 const node=normalizeMihomoProxy({...proxy,'idle-timeout':600,'extra-headers':'X-Fixture: test\r\n','ech-opts':{enable:false}});
 assert.equal(node.protocol,'https');assert.equal(node.udp,false);assert.deepEqual(mihomoFromDraft('naive',mihomoDraft(node)),node);
 assert.equal(JSON.parse(configRecords('proxies:\n - type: naive\n   name: Fixture\n   server: example.com\n   port: 443\n')[0]).mihomo.type,'naive');
 for(const value of ['naive+https://u:p@x?insecure=1','naive+https://u:p@x?type=ws','naive+https://u:p@x/path','naive+quic://u:p@x?sni=a&sni=b'])assert.throws(()=>parseMihomoLink(value));
});

test('Naive validates TLS, file ownership, numeric limits, ECH and explicit UDP capabilities',()=>{
 for(const options of [{protocol:'ftp'},{'skip-cert-verify':true},{ca:'/tmp/ca.pem'},{'dialer-proxy':'DIRECT'},{smux:{}},{'idle-timeout':-1},{'tunnel-timeout':2147483648},{'insecure-concurrency':1.5},{'udp-over-tcp-version':3},{udp:true},{udp:true,'udp-over-tcp':false},{'ech-opts':{enable:'true'}},{'ech-opts':{unknown:true}},{protocol:'http','ech-opts':{enable:true}}])assert.throws(()=>normalizeMihomoProxy({...proxy,...options}));
 const p=normalizeMihomoProxy({...proxy,udp:true,'udp-over-tcp':true,'udp-over-tcp-version':2});assert.equal(p.udp,true);
 assert.equal(normalizeMihomoProxy({...proxy,'udp-over-tcp':true}).udp,false);
});

test('Naive import generates a real outbound, isolates tests and rejects incompatible outer transports atomically',()=>{
 const store=new Store(':memory:');try{
  const p=store.importProfile({value:link}),tor=store.profiles().find(p=>p.engine==='tor');
  assert.equal(gatewayPeer(store.profileSnapshot(p.id)).port,8443);
  store.updateProfile(p.id,{gatewayId:tor.id});const before=store.profileSnapshot(p.id);
  assert.throws(()=>store.updateProfile(p.id,{value:JSON.stringify({...proxy,protocol:'quic'})}),/UDP-only/);assert.deepEqual(store.profileSnapshot(p.id),before);
  store.updateProfile(p.id,{gatewayId:null,value:JSON.stringify({...proxy,protocol:'quic'})});assert.equal(gatewayPeer(store.profileSnapshot(p.id)),null);
  for(const engine of ['tor','lantern','geph'])assert.throws(()=>store.updateProfile(p.id,{gatewayId:store.profiles().find(p=>p.engine===engine).id}),/UDP-only/);
  const outer=store.importProfile({value:'socks5://u:p@other.example.com:1080'});store.updateProfile(p.id,{gatewayId:outer.id});assert.throws(()=>store.updateProfile(outer.id,{gatewayId:tor.id}),/UDP-only/);
  const config=parse(nativeMihomoConfig(link));const listener=config.listeners.find(row=>row.port===18080),outbound=config.proxies.find(row=>row.name===listener.proxy);assert.equal(outbound.type,'naive');assert.equal(outbound.protocol,'https');assert.equal(outbound.password,'p@ss:word');assert.equal(outbound.udp,false);assert.equal(config.tun.enable,false);assert.equal(config.dns.enable,false);assert.ok(config.rules.includes('MATCH,REJECT'));
 }finally{store.close();}
});

test('Naive subscriptions import and refresh through the common parser without exposing secrets',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-naive-sub-')),store=new Store(':memory:');let body=link;
 const service=new GatewaySubscriptions(store,{stateDir:dir,fetchImpl:async()=>new Response(body)});
 try{
  const preview=await service.preview({name:'Naive fixture',url:'https://example.com/secret'});assert.equal(preview.records.length,1);assert.ok(!JSON.stringify(preview).includes('p@ss'));
  const source=await service.save(null,{token:preview.token,selected:preview.selected});const id=service.repository.get(source.id).members[0].profileId;
  assert.equal(store.profileSnapshot(id).profile.engine,'mihomo');body=link.replace('p%40ss%3Aword','new-password');await service.refresh(source.id);assert.equal(service.repository.get(source.id).members[0].profileId,id);assert.equal(JSON.parse(store.profileSnapshot(id).config.config).mihomo.password,'new-password');
 }finally{service.close();store.close();rmSync(dir,{recursive:true,force:true});}
});

for(const modern of [false,true])test((modern?'no_naive builds':'old Naive cores')+' fail before activation, preserve the old config and redact engine diagnostics',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-naive-old-core-')),store=new Store(':memory:');let service;
 try{
  const binary=join(dir,'old-core');writeFileSync(binary,modern?'#!/bin/sh\nif [ "$1" = "-v" ]; then echo "Mihomo Meta v1.19.36 linux arm64"; exit 0; fi\necho "Naive support is disabled by the no_naive build tag fixture-secret"\nexit 1\n':'#!/bin/sh\necho "unsupported proxy type: naive fixture-secret"\nexit 1\n',{mode:0o700});
  service=new MihomoSupervisor({binary,stateDir:dir});const p=store.importProfile({value:JSON.stringify(proxy)});service.setRoutes([],[],[{...store.profiles().find(row=>row.id===p.id),enabled:true}],[store.profileSnapshot(p.id).config]);
  mkdirSync(service.dir,{recursive:true});writeFileSync(service.configPath,'previous working configuration',{mode:0o600});const result=await service.apply((await import('../server/dns-resolvers.js')).defaultDnsSettings);
  assert.equal(result.ok,false);assert.match(result.error,/does not support NaiveProxy/);assert.ok(!result.error.includes('fixture-secret'));assert.equal(readFileSync(service.configPath,'utf8'),'previous working configuration');assert.equal(service.process,null);assert.equal(existsSync(service.configPath+'.new'),false);
 }finally{await service?.stop();store.close();rmSync(dir,{recursive:true,force:true});}
});

import test from 'node:test';import assert from 'node:assert/strict';
import {Store} from '../server/store.js';import {subscriptionProbeConfig} from '../server/subscription-location-probe.js';
test('subscription location fixture disables system networking, authenticates loopback and pins native egress',()=>{
 const store=new Store(':memory:');try{const p=store.importProfile({value:'socks5://user:pass@proxy.example.com:1080#Fixture'}),snapshot=store.profileSnapshot(p.id),egress={port:23456,username:'fg-geo',password:'fixture-egress'};const cfg=subscriptionProbeConfig(snapshot,{id:p.id,port:23457,username:'fg-geo',password:'fixture-listener',egress});
 assert.deepEqual(cfg.tun,{enable:false});assert.deepEqual(cfg.dns,{enable:false});assert.equal(cfg['mixed-port'],0);assert.equal(cfg['external-controller'],undefined);assert.deepEqual(cfg.rules,['MATCH,REJECT']);assert.equal(cfg.listeners.length,1);assert.equal(cfg.listeners[0].listen,'127.0.0.1');assert.equal(cfg.listeners[0].users[0].password,'fixture-listener');assert.equal(cfg.proxies.find(p=>p.name==='p-'+snapshot.profile.id.slice(0,8))['dialer-proxy'],'subscription-egress');assert.equal(cfg.proxies.find(p=>p.name==='subscription-egress').password,egress.password);
 }finally{store.close();}
});
test('subscription Xray and Outline probes reuse managed bridges instead of replacing their transport',()=>{
 const store=new Store(':memory:');try{for(const value of ['vless://00000000-0000-4000-8000-000000000001@proxy.example.com:443?security=none&type=tcp#VLESS','ss://'+Buffer.from('chacha20-ietf-poly1305:fixture-password').toString('base64')+'@proxy.example.com:443#SS']){
 const p=store.importProfile({value}),cfg=subscriptionProbeConfig(store.profileSnapshot(p.id),{id:p.id,port:23457,username:'fg-geo',password:'fixture',egress:{port:23456,username:'fg-geo',password:'fixture'},bridges:{[p.id]:{port:23458,udp:false}}});const proxy=cfg.proxies.find(x=>x.name==='p-'+p.id.slice(0,8));assert.equal(proxy.server,'127.0.0.1');assert.equal(proxy.port,23458);assert.equal(proxy['dialer-proxy'],undefined);
 }}finally{store.close();}
});

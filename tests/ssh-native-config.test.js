import test from 'node:test';import assert from 'node:assert/strict';import {parse} from 'yaml';
import {sshNativeConfig} from './ssh-native-config.mjs';
test('SSH native fixture uses actual import/compiler, preserves server pin and cannot route directly',()=>{
 const input={username:'fixture',privateKey:'-----BEGIN OPENSSH PRIVATE KEY-----\nsynthetic-not-a-real-key\n-----END OPENSSH PRIVATE KEY-----',hostKey:'ssh-ed25519 synthetic-public-key'},data=parse(sshNativeConfig(input));
 const proxy=data.proxies.find(p=>p.type==='ssh');assert.ok(proxy);assert.equal(proxy.username,input.username);assert.equal(proxy['private-key'],input.privateKey);assert.deepEqual(proxy['host-key'],[input.hostKey]);assert.equal(data.tun.enable,false);assert.equal(data['mixed-port'],0);assert.equal(data.listeners[0].proxy,proxy.name);assert.deepEqual(data.rules,['MATCH,REJECT']);assert.deepEqual(data.dns.nameserver,['tcp://127.0.0.2:15353#'+proxy.name]);
 assert.equal(data.listeners[0].listen,'127.0.0.1');assert.equal(data['external-controller'],'127.0.0.1:19090');
});

import {Auth} from '../server/auth.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {configRecords,configKind} from '../shared/gateway-config.js';
import {isVgcLink} from '../shared/vgc-config.js';
import {normalizeSsProfile} from '../server/ss-profile.js';
import {Store} from '../server/store.js';
import {subscriptionSettings} from '../server/subscription-settings.js';
import {base58,vgc,vgcFixture} from './fixtures/vgc.mjs';
const encode=bytes=>'vgc://'+base58(bytes);
test('VGC raw, wrapper and encoded path extract the same three supported connections locally',()=>{
 const link=vgc(),records=configRecords(link);
 assert.deepEqual(records.map(configKind),['WireGuard','Outline','VLESS']);
 for(const value of ['https://example.com/'+link,'https://example.com/'+encodeURIComponent(link),Buffer.from(link).toString('base64'),JSON.stringify([link])])assert.deepEqual(configRecords(value),records);
 assert.equal(configRecords(link+'\n'+link).length,6);
 assert.equal(configRecords(records[1]+'\nhttps://example.com/'+link).length,4);
 assert.equal(isVgcLink('https://example.com/ordinary-subscription'),false);
});
test('VGC imports ordinary profiles, retains WG keys, VLESS defaults and exact Outline prefix bytes',()=>{
 const store=new Store(':memory:');try{
  const rows=store.importProfiles({value:vgc()});assert.equal(rows.length,3);
  const snapshots=rows.map(row=>store.profileSnapshot(row.id));
  const wg=JSON.parse(snapshots[0].config.config);assert.equal(wg['private-key'],vgcFixture().wireguard.Interface.PrivateKey);assert.equal(wg['pre-shared-key'],vgcFixture().wireguard.Peer.PresharedKey);assert.equal(wg.ipv6,'fd00::2');
  assert.equal(normalizeSsProfile(snapshots[1].config.config).prefix_hex,'16030100a80101');
  const xray=JSON.parse(snapshots[2].config.config).outbounds[0];assert.equal(xray.protocol,'vless');assert.equal(xray.settings.vnext[0].users[0].flow,'xtls-rprx-vision');assert.equal(xray.streamSettings.realitySettings.publicKey,vgcFixture().protocol0.publicKey);assert.equal(xray.streamSettings.realitySettings.fingerprint,'chrome');
 }finally{store.close();}
});
test('VGC rejects malformed compressed data, CRC, size, extra members, trailing bytes and invalid UTF-8',()=>{
 const original=gzipSync(Buffer.from(JSON.stringify(vgcFixture())));
 const crc=Buffer.from(original);crc[crc.length-8]^=1;
 const size=Buffer.from(original);size[size.length-4]^=1;
 for(const bytes of [original.subarray(0,-1),original.subarray(0,10),crc,size,Buffer.concat([original,original]),Buffer.concat([original,Buffer.from([0])]),gzipSync(Buffer.from([255]))])assert.throws(()=>configRecords(encode(bytes)),/VGC/);
 for(const input of ['vgc://0bad','vgc://','https://example.com/vgc://abc?key=hidden','https://user@example.com/'+vgc()])assert.throws(()=>configRecords(input),/VGC/);
});
test('VGC bounds encoded and inflated input, including a forged gzip size',()=>{
 assert.throws(()=>configRecords('vgc://'+'2'.repeat(16385)),/too large/);
 const bytes=gzipSync(Buffer.from(' '.repeat(1024*1024)));assert.throws(()=>configRecords(encode(bytes)),/too large/);
 bytes.writeUInt32LE(1,bytes.length-4);assert.throws(()=>configRecords(encode(bytes)),/too large/);
 assert.throws(()=>configRecords(JSON.stringify(Array(67).fill(vgc()))),/200/);
});
test('VGC validates versions, supported variants, injection and atomic import; URL subscription fails before downloading',()=>{
 assert.throws(()=>configRecords(vgc({config:{version:2}})),/version/);
 assert.throws(()=>configRecords(vgc({config:{version:1},cloak:{}})),/Cloak/);
 const broken=vgcFixture();broken.wireguard.Interface.Address+='\nPostUp = command';assert.throws(()=>configRecords(vgc(broken)),/Invalid VGC/);
 const bad=vgcFixture();bad.protocol0.port=0;assert.throws(()=>configRecords(vgc(bad)),/Invalid VGC/);
 const store=new Store(':memory:');try{const before=store.profiles().length;const fixture=vgcFixture();fixture.wireguard.Peer.PublicKey='bad';assert.throws(()=>store.importProfiles({value:vgc(fixture)}));assert.equal(store.profiles().length,before);}finally{store.close();}
 for(const url of [vgc(),'https://example.com/'+vgc()])assert.throws(()=>subscriptionSettings({name:'Fixture',url}),/Use Add config/);
});

test('VGC preserves a literal percent-escaped prefix without interpreting it as bytes',()=>{
 const fixture=vgcFixture();fixture.shadowsocks.outline.prefix='%16';
 assert.equal(normalizeSsProfile(configRecords(vgc(fixture))[1]).prefix_hex,'253136');
});

test('VGC profiles survive portable configuration backup and restore in the existing formats',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-vgc-backup-')),store=new Store(':memory:');
 try{
  await new Auth(store.db).create({username:'owner',password:'Synthetic backup fixture password'},true);
  const rows=store.importProfiles({value:vgc()}),before=rows.map(row=>store.profileSnapshot(row.id).config);
  const backups=new ConfigurationBackups(store,{stateDir:dir}),snapshot=backups.validate(backups.capture());
  backups.apply(snapshot);assert.deepEqual(rows.map(row=>store.profileSnapshot(row.id).config),before);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test('VGC supports individual variants and ignores application settings without applying them',()=>{
 const fixture=vgcFixture();
 for(const [key,kind] of [['wireguard','WireGuard'],['shadowsocks','Outline'],['protocol0','VLESS']]){
  const records=configRecords(vgc({config:fixture.config,[key]:fixture[key],dns:{nameserver:['malicious.invalid']},rules:['MATCH,DIRECT']}));
  assert.equal(records.length,1);assert.equal(configKind(records[0]),kind);assert.ok(!records[0].includes('malicious'));
 }
});

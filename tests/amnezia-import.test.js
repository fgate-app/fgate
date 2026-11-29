import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {parse} from 'yaml';
import {Store} from '../server/store.js';
import {parseWireGuard} from '../server/gateway-config.js';
import {normalizeAmneziaWg} from '../shared/amnezia-wg.js';
import {configRecords} from '../shared/gateway-config.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
import {gatewayEditor} from '../server/gateway-editor.js';
const key=n=>Buffer.alloc(32,n).toString('base64');
const ini=`[Interface]\nPrivateKey = ${key(1)}\nAddress = 10.2.0.2/32, fd00::2/128\nDNS = 192.0.2.53\nJc = 4\nJmin = 40\nJmax = 70\nS1 = 15\nS2 = 20\nH1 = 12345\nH2 = 23456\nH3 = 34567\nH4 = 45678\n[Peer]\nPublicKey = ${key(2)}\nPresharedKey = ${key(3)}\nAllowedIPs = 0.0.0.0/0, ::/0\nEndpoint = [2001:db8::1]:51820\nPersistentKeepalive = 25`;
const envelope=(kind='awg',data={config:ini})=>({description:'Тест Amnezia',hostName:'not-the-client.example',userName:'root',password:'admin-secret',defaultContainer:`amnezia-${kind}`,containers:[{container:`amnezia-${kind}`,[kind]:{last_config:JSON.stringify(data)}}]});
const link=root=>{const data=Buffer.from(JSON.stringify(root)),size=Buffer.alloc(4);size.writeUInt32BE(data.length);return 'vpn://'+Buffer.concat([size,deflateSync(data)]).toString('base64url');};
function withStore(fn){const s=new Store(':memory:');try{return fn(s);}finally{s.close();}}
const stored=(s,id)=>JSON.parse(s.profileSnapshot(id).config.config);
test('AmneziaWG .conf, JSON and vpn link keep obfuscation, keys, IPv6 and keepalive through mihomo and edits',()=>withStore(s=>{
 for(const value of [ini,JSON.stringify(envelope()),link(envelope())]){
  const [record]=configRecords(value),row=s.importProfile({value:record});
  assert.equal(row.engine,'mihomo');assert.equal(row.protocol,'wireguard');
  const config=stored(s,row.id);
  assert.equal(config.server,'2001:db8::1');assert.equal(config.ipv6,'fd00::2');assert.equal(config['pre-shared-key'],key(3));assert.equal(config['persistent-keepalive'],25);
  assert.deepEqual(config['amnezia-wg-option'],{jc:4,jmin:40,jmax:70,s1:15,s2:20,h1:'12345',h2:'23456',h3:'34567',h4:'45678'});
  assert.ok(!JSON.stringify(config).includes('admin-secret'));assert.equal(config.dns,undefined);
  const editor=gatewayEditor(s.profileSnapshot(row.id));editor.fields.port='51821';s.updateProfile(row.id,{editor});
  assert.deepEqual(stored(s,row.id)['amnezia-wg-option'],config['amnezia-wg-option']);
  const generated=parse(buildMihomoConfig(defaultDnsSettings,{}, {profiles:s.profiles(),configs:s.db.prepare('SELECT * FROM profile_configs').all(),groups:[],devices:[]}));
  const outbound=generated.proxies.find(p=>p.name===`p-${row.id.slice(0,8)}`);
  assert.deepEqual(outbound['amnezia-wg-option'],config['amnezia-wg-option']);assert.equal(outbound['persistent-keepalive'],25);
 }
}));
test('Amnezia metadata names, explicit names and link fragments use existing naming rules',()=>withStore(s=>{
 assert.equal(s.importProfile({value:link(envelope())}).name,'Тест Amnezia');
 assert.equal(s.importProfile({value:JSON.stringify(envelope()),name:'Explicit'}).name,'Explicit');
 assert.equal(s.importProfile({value:link(envelope())+'#Fragment'}).name,'Fragment');
}));
test('selected container is required for multiple protocols and is never silently replaced',()=>withStore(s=>{
 const first=envelope(),second=envelope('wireguard',{config:ini.replace(/^J.*\n|^S.*\n|^H.*\n/gm,'')}).containers[0];
 first.containers.push(second);first.defaultContainer='amnezia-wireguard';
 assert.equal(stored(s,s.importProfile({value:link(first)}).id)['amnezia-wg-option'],undefined);
 for(const change of [{defaultContainer:'missing'},{defaultContainer:''},{containers:[first.containers[0],first.containers[0]],defaultContainer:'amnezia-awg'},{containers:{}},{containers:[null]}]){
  assert.throws(()=>s.importProfile({value:link({...first,...change})}),e=>!e.message.includes('admin-secret'));
 }
 const single=envelope();delete single.defaultContainer;assert.equal(s.importProfile({value:link(single)}).engine,'mihomo');
}));
test('AWG JSON fields absent from rendered config are retained; contradictory copies are rejected',()=>withStore(s=>{
 const root=envelope('awg',{config:ini,mtu:'1280',persistent_keep_alive:'25',S3:'2',S4:'3',I1:'<b 0x0102>',H1:'12345',protocol_version:'2.0'});
 const result=stored(s,s.importProfile({value:link(root)}).id);
 assert.equal(result.mtu,1280);assert.equal(result['amnezia-wg-option'].i1,'<b 0x0102>');assert.equal(result['amnezia-wg-option'].s3,2);
 const bad=envelope('awg',{config:ini,H1:'999'});assert.throws(()=>s.importProfile({value:link(bad)}),/Conflicting/);
}));
test('AWG3 metadata and standalone fields select version 3 and preserve advanced options',()=>withStore(s=>{
 const data={config:ini,protocol_version:'3.1',HeaderProtectionKey:key(4),ContentPaddingAddition:'4-8',RekeyAfterTime:'120',RandomTrailers:true,DisableCookies:'false'};
 const config=stored(s,s.importProfile({value:link(envelope('awg',data))}).id)['amnezia-wg-option'];
 assert.equal(config.version,3);assert.equal(config['header-protection-key'],key(4));assert.equal(config['random-trailers'],true);assert.equal(config['disable-cookies'],false);
 assert.equal(parseWireGuard(ini.replace('[Peer]',`HeaderProtectionKey = ${key(4)}\n[Peer]`))['amnezia-wg-option'].version,3);
}));
test('invalid AWG values, unsupported directives and newer versions fail instead of silently changing the protocol',()=>withStore(s=>{
 for(const config of [ini+'\nPersistentKeepalive = 0',ini.replace('Jmin = 40','Jmin = 80'),ini.replace('H1 = 12345','H1 = 4294967296'),ini.replace('Jc = 4','Jc = nope'),ini.replace('[Peer]','UnknownObfuscation = 1\n[Peer]'),ini.replace('[Peer]','PostUp = command\n[Peer]')])assert.throws(()=>parseWireGuard(config));
 for(const values of [{protocol_version:'4.0'},{protocol_version:'2',HeaderProtectionKey:key(4)},{protocol_version:'3',J1:'1'},{RandomTrailers:'yes'},{H1:'10-1'}])assert.throws(()=>s.importProfile({value:link(envelope('awg',{config:ini,...values}))}));
 assert.throws(()=>normalizeAmneziaWg({jc:1,unknown:'secret'}));
 const wg=ini.replace(/^J.*\n|^S.*\n|^H.*\n/gm,'');assert.throws(()=>s.importProfile({value:link(envelope('awg',{config:wg}))}),/missing obfuscation/);
}));
test('OpenVPN Amnezia envelope imports embedded connection and discards server credentials',()=>withStore(s=>{
 const config='client\nremote vpn.example.com 443\nproto tcp-client\n<ca>\n-----BEGIN CERTIFICATE-----\nfixture\n</ca>\n<auth-user-pass>\nclient-user\nclient-password\n</auth-user-pass>';
 for(const value of [link(envelope('openvpn',{config})),JSON.stringify(envelope('openvpn',{config}))]){
  const result=stored(s,s.importProfile({value}).id);assert.equal(result.type,'openvpn');assert.equal(result.proto,'tcp');assert.equal(result.username,'client-user');assert.ok(!JSON.stringify(result).includes('admin-secret'));
 }
}));
test('corrupt/unsupported Amnezia imports leave no profiles or configs behind, including batches',()=>withStore(s=>{
 const before=s.profiles().length,configs=s.db.prepare('SELECT COUNT(*) AS n FROM profile_configs').get().n;
 for(const value of [link(envelope('sftp')),link(envelope('awg',{config:'secret invalid'})),link({...envelope(),containers:[]}),link(envelope()).slice(0,-6)]){
  assert.throws(()=>s.importProfiles({value:link(envelope())+'\n'+value}),e=>!e.message.includes('admin-secret'));
  assert.equal(s.profiles().length,before);assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM profile_configs').get().n,configs);
 }
}));
test('Amnezia Xray object/string exports and older packed Xray preserve connection and strip runtime settings',()=>withStore(s=>{
 const xray={dns:{servers:['192.0.2.53']},inbounds:[{port:1234}],outbounds:[{protocol:'vless',settings:{vnext:[{address:'example.com',port:443,users:[{id:'fixture',encryption:'none'}]}]},streamSettings:{security:'reality',network:'tcp',realitySettings:{serverName:'example.org',fingerprint:'chrome',publicKey:'fixture',shortId:'1234',privateKey:'server-secret'}}}]};
 for(const last_config of [xray,JSON.stringify(xray)]){
  const root={description:'XR',defaultContainer:'amnezia-xray',containers:[{container:'amnezia-xray',xray:{last_config}}]};
  for(const value of [link(root),JSON.stringify(root)]){
   const row=s.importProfile({value});assert.equal(row.engine,'xray');const config=stored(s,row.id);assert.equal(config.outbounds[0].streamSettings.realitySettings.serverName,'example.org');assert.equal(config.inbounds,undefined);assert.ok(!JSON.stringify(config).includes('server-secret'));
  }
 }
 assert.equal(s.importProfile({value:link(xray)}).engine,'xray');
}));
test('runtime validation sees AWG parameters before insertion and failure rolls back the whole batch',()=>withStore(s=>{
 const count=s.profiles().length;let calls=0;
 s.validateGateway=({config})=>{calls++;const proxy=JSON.parse(config.config);assert.equal(proxy['amnezia-wg-option'].jc,4);if(calls===2)throw Error('Fixture runtime rejection');};
 assert.throws(()=>s.importProfiles({value:link(envelope())+'\n'+link(envelope())}),/runtime rejection/);
 assert.equal(calls,2);assert.equal(s.profiles().length,count);
}));

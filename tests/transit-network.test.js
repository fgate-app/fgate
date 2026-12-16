import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Auth} from '../server/auth.js';
import {Store} from '../server/store.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {normalizeNetworkSetup} from '../shared/network.js';
import {validateTransit,normalizeTransit,transitConfig,transitContains} from '../shared/network-transit.js';
import {validateNetworkSetup} from '../server/network.js';
import {TransitNetwork,transitNft} from '../server/transit-network.js';
import {createTransitClients} from '../server/transit-clients.js';
import {buildMihomoConfig} from '../server/mihomo.js';
const interfaces=[{name:'eth0',type:'ethernet',addresses:['192.168.1.86/24']},{name:'wlan0',type:'wifi',addresses:[]}];
const transit={enabled:true,interface:'eth0',subnets:['192.168.1.24/24'],returnGateway:'192.168.1.1',routeId:'builtin-auto'};
const setup={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',subnet:'10.20.0.1/24',ssid:'Fixture',password:'testpass123'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'},transit};
test('transit coexists with AP DHCP on the same uplink without changing own addressing; old data stays disabled',()=>{
 const result=validateNetworkSetup(setup,interfaces);assert.deepEqual(result.transit.subnets,['192.168.1.0/24']);assert.equal(result.client.subnet,setup.client.subnet);assert.deepEqual(result.dhcp,setup.dhcp);assert.equal(normalizeNetworkSetup({client:{subnet:'10.20.0.1/24'}}).transit.enabled,false);
 for(const value of [{interface:'wlan0'},{subnets:['10.20.0.0/24']},{subnets:['192.168.1.0/24','192.168.1.24/32']},{subnets:['127.0.0.0/8']},{subnets:['224.0.0.1/32']},{subnets:['198.18.0.0/15']},{returnGateway:'192.168.2.1'},{returnGateway:'192.168.1.86'},{returnGateway:'192.168.1.255'},{enabled:'true'},{routeId:'bad\nMATCH,DIRECT'},{interface:'bad"'}])assert.throws(()=>validateNetworkSetup({...setup,transit:{...transit,...value}},interfaces));
 assert.equal(validateTransit(transit,{checkInterfaces:false}).enabled,true);
});
test('transit fallback follows explicit rules and cannot skip a dead or UDP-incapable gateway',()=>{
 const store=new Store(':memory:');try{const direct=store.profiles().find(p=>p.engine==='direct');const config=buildMihomoConfig(store.dnsSettings(),{}, {devices:[{identifier:'192.168.1.24',routeId:direct.id}],groups:[],profiles:store.profiles(),configs:[],transit:{...transit,routeId:'missing'}});assert.ok(config.includes('device: Meta'));assert.ok(config.indexOf('SRC-IP-CIDR,192.168.1.24/32,DIRECT')<config.indexOf('SRC-IP-CIDR,192.168.1.24/24,REJECT'));assert.ok(config.indexOf('SRC-IP-CIDR,192.168.1.24/24,REJECT')<config.indexOf('MATCH,DIRECT'));}finally{store.close();}
});
test('portable backup retains transit references, rejects malformed config and protects referenced gateways',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-backup-')),store=new Store(':memory:');try{const proxy=store.importProfile({value:'socks5://proxy.example:1080#Transit'});store.updateNetworkSettings({...setup,transit:{...transit,routeId:proxy.id}},interfaces);assert.throws(()=>store.removeProfile(proxy.id),/transit/);const backups=new ConfigurationBackups(store,{stateDir:dir});const snapshot=backups.capture();assert.equal(JSON.parse(snapshot.tables.network_settings[0].value).transit.routeId,proxy.id);assert.equal(backups.validate(snapshot,{factory:true}).tables.network_settings.length,1);const invalid=structuredClone(snapshot),value=JSON.parse(invalid.tables.network_settings[0].value);value.transit.subnets=['bad\nMATCH,DIRECT'];invalid.tables.network_settings[0].value=JSON.stringify(value);assert.throws(()=>backups.validate(invalid,{factory:true}));assert.throws(()=>store.updateNetworkSettings({...setup,transit:{...transit,routeId:'missing'}},interfaces),/existing/);}finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('observed routed clients reuse samples and never inherit the router MAC or DHCP lease',()=>{
 let clock=100;const collect=createTransitClients({now:()=>clock}),config={transit:{...transit,subnets:['192.168.1.0/24']}},sample={available:true,paths:[{sourceIP:'192.168.1.24',upload:12,download:30},{sourceIP:'192.168.1.25',upload:1},{sourceIP:'10.20.0.2'}]};const clients=collect(config,[],sample);assert.deepEqual(clients.map(c=>c.ip),['192.168.1.24','192.168.1.25']);assert.ok(clients.every(c=>c.mac==='' && c.expiresAt===null && c.online));assert.equal(collect(config,[],{available:false})[0].online,null);clock+=300001;assert.equal(collect(config,[],{available:true,paths:[]}).length,0);
});
test('runtime keeps a closed fallback and restores only owned sysctls; stable watchdog does not rewrite files',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-runtime-')),calls=[],values=new Map(),rules=[];let up=true;
 const run=async(command,args)=>{calls.push([command,args]);if(command==='ip' && args.includes('rule') && args.includes('show'))return JSON.stringify(rules);if(command==='ip' && args.includes('rule') && args.includes('add')){rules.push({priority:Number(args[args.indexOf('priority')+1]),fwmark:args[args.indexOf('fwmark')+1].split('/')[0],table:Number(args.at(-1))});return '';}
 if(command==='ip' && args.includes('link')){if(!up)throw Error('missing');return JSON.stringify([{ifindex:20,flags:['UP']}]);}if(command==='ip' && args.includes('route') && args.includes('show'))return JSON.stringify([{dst:'192.168.1.0/24',gateway:transit.returnGateway,dev:'eth0',protocol:242,flags:['onlink']}]);if(command==='sysctl'){if(args[0]==='-n')return values.get(args[1]) || '1';const [key,value]=args[1].split('=');values.set(key,value);}if(command==='nft' && args[0]==='list')throw Error('absent');return '';};
 const runtime=new TransitNetwork({run,runDir:dir,stateDir:dir});try{await runtime.apply({...transit,subnets:['192.168.1.0/24']});assert.ok(calls.some(([c,a])=>c==='ip' && a.includes('unreachable')));assert.ok(readFileSync(join(dir,'transit.next.nft'),'utf8').includes('redirect to :53053'));const count=calls.length;await runtime.reconcile();assert.equal(calls.slice(count).filter(([command,args])=>command==='ip' && args.includes('link')).length,1);assert.ok(!calls.slice(count).some(([c,a])=>c==='ip' && a.includes('replace') || c==='sysctl' && a[0]==='-w'));up=false;await runtime.reconcile();await runtime.suspend();assert.ok(!calls.some(([c,a])=>c==='nft' && a[0]==='delete'));await runtime.apply({enabled:false});assert.equal(values.get('net/ipv4/conf/eth0/rp_filter'),'1');}finally{rmSync(dir,{recursive:true,force:true});}
});
test('nft transit capture is scoped, source-preserving and rejects IPv6 bypass',()=>{const text=transitNft(transit);assert.ok(!text.includes('masquerade'));assert.ok(text.includes('fib daddr type local return'));assert.ok(text.includes('meta nfproto ipv6 counter drop'));assert.ok(text.includes('oifname != "Meta" counter drop'));});

test('recovery rejects unrelated sysctls before running privileged commands',async()=>{const dir=mkdtempSync(join(tmpdir(),'fg-transit-recover-'));let commands=0;try{writeFileSync(join(dir,'transit-runtime.json'),JSON.stringify({config:{enabled:false},sysctls:{'kernel.panic':'1'}}));const runtime=new TransitNetwork({run:async()=>{commands++;return '';},runDir:dir,stateDir:dir});await assert.rejects(runtime.recover(value=>value),/Invalid transit runtime/);assert.equal(commands,0);}finally{rmSync(dir,{recursive:true,force:true});}});

test('new transit settings default to automatic; existing subnet restrictions stay manual',()=>{
 assert.equal(normalizeTransit().mode,'auto');assert.equal(normalizeTransit(transit).mode,'manual');
 const automatic=validateNetworkSetup({...setup,transit:{...transit,mode:'auto',subnets:[]}},interfaces);assert.equal(automatic.transit.mode,'auto');
 assert.throws(()=>validateTransit({...transit,mode:'unknown'},{interfaces}),/automatic/);
 assert.throws(()=>validateTransit({...transit,mode:'manual',subnets:[]},{interfaces}),/between/);
});
test('automatic scope accepts multiple source networks while excluding host, DHCP and reserved sources',()=>{
 const value=transitConfig({...setup,transit:{...transit,mode:'auto',subnets:[]}},interfaces),input={...setup,transit:value};
 for(const address of ['192.168.1.24','192.168.88.25','10.40.0.8','100.64.2.1'])assert.equal(transitContains(input,address),true,address);
 for(const address of ['192.168.1.86','10.20.0.24','127.0.0.1','169.254.1.2','198.18.0.12','224.1.1.1','255.255.255.255'])assert.equal(transitContains(input,address),false,address);
 const nft=transitNft(value);assert.ok(nft.includes('ip daddr @clients'));assert.ok(nft.includes('update @clients { ip saddr timeout 1d }'));assert.ok(nft.includes('chain local_reply'));assert.ok(nft.includes('fib saddr type local drop'));assert.ok(nft.includes('meta nfproto ipv4 udp dport 53'));assert.ok(!nft.includes('ip saddr { 192.168.1.0/24 }'));
});
test('automatic engine fallback is TUN-only, follows explicit rules and excludes owned sources',()=>{
 const store=new Store(':memory:');try{const direct=store.profiles().find(p=>p.engine==='direct'),value=transitConfig({...setup,transit:{...transit,mode:'auto',subnets:[],routeId:direct.id}},interfaces);const config=buildMihomoConfig(store.dnsSettings(),{}, {devices:[{identifier:'192.168.88.25',routeId:'missing'}],groups:[],profiles:store.profiles(),configs:[],transit:value});assert.ok(config.includes('(IN-TYPE,TUN)'));assert.ok(config.includes('(SRC-IP-CIDR,0.0.0.0/0)'));assert.ok(config.includes('(SRC-IP-CIDR,192.168.1.86/32)'));assert.ok(config.indexOf('SRC-IP-CIDR,192.168.88.25/32,REJECT')<config.indexOf('(IN-TYPE,TUN)'));assert.ok(config.indexOf('(IN-TYPE,TUN)')<config.indexOf('MATCH,DIRECT'));}finally{store.close();}
});
test('portable backup preserves automatic mode without copying device-specific exclusions',()=>{
 const directory=mkdtempSync(join(tmpdir(),'fg-transit-auto-backup-')),store=new Store(':memory:'),target=new Store(':memory:');try{store.updateNetworkSettings({...setup,transit:{...transit,mode:'auto',subnets:[]}},interfaces);const backups=new ConfigurationBackups(store,{stateDir:directory}),snapshot=backups.validate(backups.capture(),{factory:true});const value=JSON.parse(snapshot.tables.network_settings[0].value);assert.equal(value.transit.mode,'auto');assert.equal(value.transit.excludedSources,undefined);new Auth(target.db);const restore=new ConfigurationBackups(target,{stateDir:directory});restore.apply(snapshot);assert.equal(target.networkSettings().transit.mode,'auto');assert.deepEqual(target.networkSettings().transit.subnets,[]);}finally{store.close();target.close();rmSync(directory,{recursive:true,force:true});}
});

test('reapplying transit preserves valid learned clients and discards excluded or malformed entries',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-set-')),value=transitConfig({...setup,transit:{...transit,mode:'auto',subnets:[]}},interfaces);
 const run=async(command,args)=>{
  if(command==='nft' && args.includes('set'))return JSON.stringify({nftables:[{set:{name:'clients',elem:[{elem:{val:'192.168.88.25',expires:1234}},'192.168.1.24','192.168.1.86','10.20.0.24','invalid; drop']}}]});
  if(command==='nft')return '';
  if(command==='ip' && args.includes('link'))throw Error('Missing TUN');
  if(command==='ip' && args.includes('-j'))return '[]';
  if(command==='sysctl' && args[0]==='-n')return '1';
  return '';
 };
 try{await new TransitNetwork({run,stateDir:dir}).apply(value);const file=readFileSync(join(dir,'transit.next.nft'),'utf8'),line=file.split('\n').find(row=>row.includes('elements ='));assert.ok(line.includes('192.168.88.25'));assert.ok(line.includes('192.168.1.24'));assert.ok(!line.includes('192.168.1.86') && !line.includes('10.20.0.24') && !line.includes('invalid'));assert.ok(file.includes('ip daddr { 192.168.1.0/24 } return'));}finally{rmSync(dir,{recursive:true,force:true});}
});

test('inactive subnet drafts do not block automatic mode; enabling them strictly validates CIDR',()=>{
 const value={...transit,mode:'auto',subnets:['not-a-subnet','192.168.1.0/24','192.168.1.1/32']};assert.deepEqual(validateTransit(value,{interfaces}).subnets,value.subnets);assert.throws(()=>validateTransit({...value,mode:'manual'},{interfaces}),/valid unicast/);assert.throws(()=>validateTransit({...value,subnets:[{}]},{interfaces}),/up to/);
});
test('persistent transit suspension blocks capture, survives helper recovery, and a new apply releases it',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-transit-pause-')),value=transitConfig({...setup,transit:{...transit,mode:'auto',subnets:[]}},interfaces),calls=[];
 const run=async(command,args)=>{calls.push([command,args]);if(command==='ip' && args.includes('link'))return JSON.stringify([{ifindex:20,flags:['UP']}]);if(command==='ip' && args.includes('-j'))return '[]';if(command==='nft' && args.includes('set'))return '{"nftables":[]}';if(command==='sysctl' && args[0]==='-n')return '1';return '';};
 try{const runtime=new TransitNetwork({run,stateDir:dir});await runtime.apply(value);await runtime.suspend({persistent:true});assert.equal(JSON.parse(readFileSync(join(dir,'transit-runtime.json'))).config.suspended,true);assert.ok(readFileSync(join(dir,'transit.next.nft'),'utf8').includes('meta mark '+0x46470100+' counter drop'));const restored=new TransitNetwork({run,stateDir:dir});await restored.recover(config=>validateTransit(config,{interfaces}));const index=calls.length;await restored.reconcile();assert.ok(!calls.slice(index).some(([command,args])=>command==='ip' && args.includes('replace')));await restored.apply(value);assert.ok(readFileSync(join(dir,'transit.next.nft'),'utf8').includes('oifname != "Meta" counter drop'));}finally{rmSync(dir,{recursive:true,force:true});}
});

for(const mode of ['auto','manual'])test(`return route recovery (${mode}) works with a stable or absent TUN and preserves healthy routes`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-return-recovery-')),calls=[];let routes=[],up=true,fail=false;
 const config={...transit,mode,subnets:['192.168.1.0/24','192.168.3.0/24']};
 const run=async(command,args)=>{
  calls.push([command,args]);
  if(command==='ip' && args.includes('route') && args.includes('show'))return JSON.stringify(routes);
  if(command==='ip' && args.includes('link'))return JSON.stringify(up?[{ifindex:20,flags:['UP']}]:[]);
  if(command==='ip' && args.includes('replace') && args.includes('via')){
   if(fail)throw Error('Network is down');
   const dst=args[3];routes=routes.filter(row=>row.dst!==dst);routes.push({dst,gateway:config.returnGateway,dev:'eth0',protocol:242,metric:mode==='auto'?10:undefined,flags:['onlink']});
  }
  if(command==='sysctl' && args[0]==='-n')return '2';return '';
 };
 try{
  const runtime=new TransitNetwork({run,stateDir:dir});runtime.config=config;
  await runtime.reconcile();assert.equal(routes.length,mode==='auto'?1:2);
  const identity=runtime.tunIdentity,start=calls.length;await runtime.reconcile();assert.equal(runtime.tunIdentity,identity);
  assert.ok(!calls.slice(start).some(([c,a])=>c==='nft' || a.includes('replace') || a.includes('flush') || c==='sysctl'));
  routes=[];fail=true;await assert.rejects(runtime.reconcile(),/Network is down/);fail=false;
  await runtime.reconcile();assert.equal(routes.length,mode==='auto'?1:2);assert.equal(runtime.tunIdentity,identity);
  up=false;routes=[];await runtime.reconcile();assert.equal(routes.length,mode==='auto'?1:2);assert.equal(runtime.tunIdentity,null);
  routes=[];runtime.config={...config,suspended:true};let count=calls.length;await runtime.reconcile();assert.equal(calls.length,count);
  runtime.config={...config,enabled:false};await runtime.reconcile();assert.equal(calls.length,count);
  runtime.config=config;routes=[{dst:'default',protocol:99}];count=calls.length;await assert.rejects(runtime.reconcile(),/already in use/);assert.ok(!calls.slice(count).some(([,a])=>a.includes('replace')));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

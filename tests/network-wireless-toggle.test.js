import test from 'node:test';
import assert from 'node:assert/strict';
import {validateNetworkSetup,buildNetworkPlan} from '../server/network.js';
import {normalizeNetworkSetup,clientNetworks,requiredNetworkInterfaces} from '../shared/network.js';
import {runtimeNetworks,primaryNetworkSetup} from '../server/network-runtime.js';
import {canReuseNetwork} from '../server/network-reuse.js';
import {transitConfig} from '../shared/network-transit.js';
import {clientPresence} from '../server/client-status.js';
const interfaces=[{name:'wan0',type:'ethernet',state:'up',carrier:true,addresses:['192.0.2.2/24']},{name:'lan0',type:'ethernet',state:'up',carrier:true,addresses:[]},{name:'wlan0',type:'wifi',state:'up',carrier:true,addresses:[]}];
const setup={uplink:{interface:'wan0'},client:{type:'ap',interface:'wlan0',ssid:'Saved Wi-Fi',password:'saved password',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'},wired:{enabled:true,interface:'lan0',subnet:'10.30.0.1/24',dhcp:{start:'10.30.0.100',end:'10.30.0.200'}}};
test('legacy Wi-Fi remains enabled; disabled Wi-Fi preserves credentials without requiring its adapter',()=>{
 assert.equal(normalizeNetworkSetup(setup).client.enabled,true);
 const off=validateNetworkSetup({...setup,client:{...setup.client,enabled:false}},interfaces.filter(i=>i.type!=='wifi'));
 assert.equal(off.client.enabled,false);assert.equal(off.client.ssid,setup.client.ssid);assert.equal(off.client.password,setup.client.password);
 assert.deepEqual(clientNetworks(off).map(n=>n.interface),['lan0']);assert.deepEqual(requiredNetworkInterfaces(off),['wan0','lan0']);assert.deepEqual(runtimeNetworks(off).map(n=>[n.interface,n.type]),[['lan0','ethernet']]);
 assert.ok(buildNetworkPlan(off).some(s=>s.includes('disabled')));assert.ok(!buildNetworkPlan(off).some(s=>s.includes('access point')));
 const on=validateNetworkSetup({...off,client:{...off.client,enabled:true}},interfaces);assert.equal(clientNetworks(on).length,2);assert.equal(on.client.password,setup.client.password);
 assert.throws(()=>validateNetworkSetup({...off,client:{...off.client,enabled:true}},interfaces.filter(i=>i.type!=='wifi')),/existing interface/);
});
test('disabled Wi-Fi is excluded from overlap checks but enabled wired validation remains strict',()=>{
 const off=validateNetworkSetup({...setup,client:{...setup.client,enabled:false},wired:{...setup.wired,subnet:setup.client.subnet,dhcp:setup.dhcp}},interfaces);
 assert.equal(clientNetworks(off).length,1);
 assert.throws(()=>validateNetworkSetup({...off,wired:{...off.wired,interface:'missing'}},interfaces),/existing interface/);
 assert.throws(()=>validateNetworkSetup({...off,wired:{...off.wired,subnet:'192.0.2.1/24',dhcp:{start:'192.0.2.100',end:'192.0.2.200'}}},interfaces),/overlaps/);
});
test('all own networks can be disabled, with only uplink/transit remaining',async()=>{
 const off=validateNetworkSetup({...setup,client:{...setup.client,enabled:false},wired:{...setup.wired,enabled:false},transit:{enabled:true,mode:'auto',interface:'wan0',returnGateway:'192.0.2.1',routeId:'builtin-auto'}},interfaces);
 assert.deepEqual(clientNetworks(off),[]);assert.deepEqual(runtimeNetworks(off),[]);assert.deepEqual(requiredNetworkInterfaces(off),['wan0']);assert.equal(off.transit.enabled,true);assert.ok(!transitConfig(off).excludedSources.includes('10.20.0.0/24'));assert.throws(()=>validateNetworkSetup({...setup,client:{...setup.client,enabled:'false'}},interfaces),/boolean/);assert.equal(off.wired.interface,'lan0');
 assert.equal(await clientPresence(off,{run:()=>{throw Error('Disabled network must not be probed')}}),null);
 const parsed={uplink:'wan0',client:null,clientType:null,networks:[]};let probes=0;
 assert.equal(await canReuseNetwork({current:{...parsed,uplinkSubnet:'192.0.2.2/24'},parsed,apConfig:null,savedApConfig:null,daemonRunning:()=>{throw Error('No DHCP/AP daemon expected')},run:async(command,args)=>{probes++;if(command==='ip'){assert.ok(!args.includes(null));return 'inet 192.0.2.2/24 scope global';}return command==='sysctl'?'1':'';}}),true);assert.equal(probes,3);
});

test('AP credentials reach the launch configuration but not runtime inventory; wired primary has no AP secrets',()=>{
 const ap=validateNetworkSetup(setup,interfaces);assert.equal(primaryNetworkSetup(ap).client.ssid,setup.client.ssid);assert.equal(primaryNetworkSetup(ap).client.password,setup.client.password);assert.equal(runtimeNetworks(ap)[0].password,undefined);
 const off=validateNetworkSetup({...setup,client:{...setup.client,enabled:false}},interfaces);assert.equal(primaryNetworkSetup(off).client.type,'ethernet');assert.equal(primaryNetworkSetup(off).client.password,undefined);off.wired.enabled=false;assert.equal(primaryNetworkSetup(off),null);
});

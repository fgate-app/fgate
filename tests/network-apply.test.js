import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {applyNetworkSettings} from '../server/network-apply.js';
const interfaces=[{name:'eth0',type:'ethernet',addresses:['192.168.1.86/24']},{name:'wlan0',type:'wifi',addresses:[]}];
const previous={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',ssid:'Before',password:'fixturepass123',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'},transit:{enabled:true,mode:'auto',interface:'eth0',subnets:[],returnGateway:'192.168.1.1',routeId:'builtin-auto'}};
async function fixture(action){const store=new Store(':memory:');store.updateNetworkSettings(previous,interfaces);try{await action(store);}finally{store.close();}}
test('failed engine recovery still restores helper with capture blocked and reports both failures',()=>fixture(async store=>{
 const calls=[],snapshot=store.networkSettingsRecord(),supervisor={lanSubnets:['10.20.0.1/24'],status:()=>({state:'running'})};let engineCalls=0,helperCalls=0;
 await assert.rejects(applyNetworkSettings(store,{...previous,client:{...previous.client,ssid:'After'}},{interfaces,supervisor,backup:async()=>({id:'safety'}),pauseTransit:async()=>{calls.push('pause');return {ok:true};},applyRoutes:async()=>{calls.push('engine');if(++engineCalls===2)throw Error('old engine rejected');},networkApply:async setup=>{calls.push('helper');if(++helperCalls===1)return {ok:false,error:'new helper rejected'};assert.equal(setup.client.ssid,'Before');assert.equal(setup.suspendTransit,true);return {ok:false,error:'old helper rejected'};}}),error=>/new helper rejected/.test(error.message) && /old engine rejected/.test(error.message) && /old helper rejected/.test(error.message));
 assert.deepEqual(calls,['pause','engine','helper','engine','helper']);assert.equal(store.networkSettingsRecord(),snapshot);assert.deepEqual(supervisor.lanSubnets,['10.20.0.1/24']);
}));
test('failed database recovery never reactivates transit against an unconfirmed policy',()=>fixture(async store=>{
 const supervisor={lanSubnets:[],status:()=>({state:'running'})};let engineCalls=0,helperCalls=0;store.restoreNetworkSettingsRecord=()=>{throw Error('database recovery failed');};
 await assert.rejects(applyNetworkSettings(store,{...previous,client:{...previous.client,ssid:'After'}},{interfaces,supervisor,backup:async()=>null,pauseTransit:async()=>({ok:true}),applyRoutes:async()=>{engineCalls++;},networkApply:async setup=>{if(++helperCalls===1)throw Error('apply failed');assert.equal(setup.suspendTransit,true);return {ok:true};}}),/database recovery failed/);
 assert.equal(engineCalls,1);assert.equal(helperCalls,2);
}));
test('capture stays paused until policy is ready and a successful apply restores normal operation',()=>fixture(async store=>{
 const calls=[],supervisor={status:()=>({state:'running'})};const result=await applyNetworkSettings(store,previous,{interfaces,supervisor,backup:async()=>({id:'safety'}),pauseTransit:async()=>{calls.push('pause');return {ok:true};},applyRoutes:async()=>{calls.push('policy');},networkApply:async setup=>{calls.push('capture');assert.notEqual(setup.suspendTransit,true);return {ok:true};}});assert.deepEqual(calls,['pause','policy','capture']);assert.equal(result.backupId,'safety');
}));

test('rollback restores the applied network while keeping a separately saved draft intact',()=>fixture(async store=>{
 const active=store.networkSettings(),draft={...previous,client:{...previous.client,ssid:'Saved draft'}};store.updateNetworkSettings(draft,interfaces);const saved=store.networkSettingsRecord(),supervisor={networkSetup:active,lanSubnets:[],status:()=>({state:'running'})};let calls=0;
 await assert.rejects(applyNetworkSettings(store,{...previous,client:{...previous.client,ssid:'Failed new value'}},{interfaces,supervisor,backup:async()=>null,pauseTransit:async()=>({ok:true}),applyRoutes:async()=>{},networkApply:async setup=>{if(++calls===1)throw Error('Apply rejected');assert.equal(setup.client.ssid,'Before');return {ok:true};}}),/Apply rejected/);assert.equal(store.networkSettingsRecord(),saved);assert.equal(supervisor.networkSetup.client.ssid,'Before');
}));

test('local DNS updates after interfaces are applied and rolls back with a rejected network transaction',()=>fixture(async store=>{
 const active=store.networkSettings(),supervisor={networkSetup:active,status:()=>({state:'running'})},events=[];let dnsCalls=0;
 const options={interfaces,supervisor,backup:async()=>null,pauseTransit:async()=>({ok:true}),applyRoutes:async()=>{},networkApply:async setup=>{events.push('helper:'+setup.client.ssid);return {ok:true};},syncDns:async()=>{events.push('dns:'+supervisor.networkSetup.client.ssid);if(++dnsCalls===1)throw Error('DNS rejected');}};
 await assert.rejects(applyNetworkSettings(store,{...previous,client:{...previous.client,ssid:'After'}},options),/DNS rejected/);
 assert.deepEqual(events,['helper:After','dns:After','helper:Before','dns:Before']);assert.equal(supervisor.networkSetup.client.ssid,'Before');
 events.length=0;await applyNetworkSettings(store,{...previous,client:{...previous.client,ssid:'Ready'}},options);assert.deepEqual(events,['helper:Ready','dns:Ready']);
}));

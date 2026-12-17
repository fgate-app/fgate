import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {SetupManager} from '../server/setup-manager.js';
import {FilterPolicy} from '../server/filter-policy.js';
import {ConfigurationBackups} from '../server/configuration-backup.js';
import {setupFingerprint} from '../server/setup-state.js';
import {normalizeAdGuardSettings} from '../shared/adguard-policy.js';
const interfaces=[{name:'eth0',type:'ethernet',carrier:true,addresses:['192.0.2.10/24']},{name:'wlan0',type:'wifi'}];
async function fixture(action){
 const directory=mkdtempSync(join(tmpdir(),'fg-setup-manager-')),store=new Store(':memory:'),calls=[];
 let settings=normalizeAdGuardSettings({protectionEnabled:false}),rules=['||existing.example^'];
 const supervisor={status:()=>({state:'running'}),setRoutes(...args){this._routes={profiles:args[2]};},reapply:async()=>({ok:true}),apply:async()=>{calls.push('dns');return {ok:true};}},filter={status:()=>({state:'running'}),ensure:async()=>({ok:true}),configuration:async()=>settings,configure:async value=>{settings=normalizeAdGuardSettings(value);return settings;},userRules:async()=>[...rules],policySnapshot:async()=>({filters:[],userRules:[...rules]}),reconcileUserRules:async(previous,desired)=>{rules=[...rules.filter(rule=>!previous.includes(rule)),...desired];},reconcileFilters:async()=>{}};
 const manager=new SetupManager({store,supervisor,filter,filterPolicy:new FilterPolicy(store,filter),interfaces:()=>interfaces,backups:new ConfigurationBackups(store,{stateDir:directory}),networkApply:async()=>{calls.push('network');return {ok:true};},networkStop:async()=>{calls.push('network-stop');return {ok:true};},networkSuspend:async()=>({ok:true}),zapretApply:async()=>({ok:true}),zapretStatus:async()=>({running:false}),stopZapret:async()=>{calls.push('dpi-stop');return {ok:true};},selectDns:async()=>store.dnsSettings(),verify:async()=>true});
 const input=()=>{const context=manager.context();context.network.transit.returnGateway='192.0.2.1';return {revision:context.revision,networkSetup:context.network,services:[],serviceRoutes:{},blockAds:false,blockTrackers:false,otherTraffic:'builtin-direct'};};
 try{await action({store,manager,calls,input,filter,supervisor,getRules:()=>rules});}finally{manager.close();store.close();rmSync(directory,{recursive:true,force:true});}
}
test('real setup orchestration saves DNS/network, retains user filters and commits only after browser confirmation',()=>fixture(async({manager,input,store,calls})=>{
 const plan=await manager.prepare(input()),result=await manager.apply(plan.id);assert.equal(result.state,'awaiting-confirmation');assert.equal(manager.pending,true);assert.equal(store.hasNetworkSettings(),true);assert.equal(store.dnsSettings().enhancedMode,'fake-ip');assert.equal(calls.filter(row=>row==='network').length,1);const previous=JSON.stringify(manager.state.record.plan.previousFilterConfiguration);await manager.apply(plan.id);assert.equal(calls.filter(row=>row==='network').length,1);assert.equal(JSON.stringify(manager.state.record.plan.previousFilterConfiguration),previous);await manager.confirm(result.id,result.confirmation);assert.equal(manager.pending,false);assert.equal(store.settings().setupCompleted,true);assert.equal(store.settings().setupPending,false);
}));
test('a network apply failure restores the full previous configuration and filter rules',()=>fixture(async({manager,input,store,calls,getRules,filter})=>{
 const before=setupFingerprint(store),oldRules=getRules(),plan=await manager.prepare(input());manager.networkApply=async()=>{await filter.reconcileUserRules([],['||new-ad.example^']);throw Error('Network apply failed.');};
 await assert.rejects(manager.apply(plan.id),/Network apply failed/);assert.equal(manager.status().state,'rolled-back');assert.equal(setupFingerprint(store),before);assert.deepEqual(getRules(),oldRules);assert.ok(calls.includes('network-stop'));assert.ok(calls.includes('dpi-stop'));
}));
test('a routing recovery failure still restores filtering and network with capture suspended',()=>fixture(async({manager,input,store,supervisor,filter})=>{
 store.updateNetworkSettings({...input().networkSetup},interfaces);const plan=await manager.prepare(input()),result=await manager.apply(plan.id);let restored=false;const configure=filter.configure;filter.configure=async value=>{restored=true;return configure(value);};supervisor.reapply=async()=>{throw Error('engine unavailable');};let suspended=false;manager.networkApply=async network=>{suspended=network.suspendTransit===true;return {ok:true};};await assert.rejects(manager.rollback(),/routing/);assert.equal(manager.status().state,'recovery-failed');assert.equal(restored,true);assert.equal(suspended,true);supervisor.reapply=async()=>({ok:true});await manager.rollback();assert.equal(manager.pending,false);assert.equal(result.state,'awaiting-confirmation');
}));

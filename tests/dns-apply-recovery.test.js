import test from 'node:test';import assert from 'node:assert/strict';
import {applyDnsSettings} from '../server/dns-apply.js';import {defaultDnsSettings} from '../server/dns-resolvers.js';
function fixture(){let saved=structuredClone(defaultDnsSettings),writes=0;const calls=[];return {calls,get saved(){return saved;},get writes(){return writes;},store:{dnsSettings:()=>saved,routeGroups(){},updateDnsSettings(value){writes++;saved=value;return saved;}},supervisor:{status:()=>({state:'running'}),apply:async value=>{calls.push(value);return {ok:true};}},filter:{status:()=>({state:'running'}),ensure:async()=>({ok:true})}};}
for(const failure of ['false','throw'])test('failed DNS filter '+failure+' does not save settings and restores the prior engine config',async()=>{
 const f=fixture(),before=f.saved;f.filter.ensure=async()=>{if(failure==='throw')throw Error('private upstream configuration');return {ok:false,error:'private configuration'};};
 const result=await applyDnsSettings(f.store,{...f,save:true,input:{...defaultDnsSettings,enhancedMode:'redir-host'}});
 assert.equal(result.status,502);assert.equal(result.data.code,'DNS_FILTER_UNAVAILABLE');assert.equal(f.writes,0);assert.deepEqual(f.calls.at(-1),before);assert.doesNotMatch(JSON.stringify(result),/private/);
});
test('failed rollback is explicit; no further automatic retries occur inside DNS apply',async()=>{
 const f=fixture();f.filter.ensure=async()=>({ok:false});f.supervisor.apply=async()=>({ok:f.calls.push('apply')===1});const result=await applyDnsSettings(f.store,{...f,save:true,input:{...defaultDnsSettings,enhancedMode:'redir-host'}});assert.equal(result.data.code,'DNS_RECOVERY_FAILED');assert.equal(f.calls.length,2);assert.equal(f.writes,0);
});
test('successful DNS saves after readiness, including disabled filtering with a running DNS service',async()=>{
 const f=fixture();f.filter.ensure=async()=>{assert.equal(f.writes,0);return {ok:true,filtering:false};};const result=await applyDnsSettings(f.store,{...f,save:true,input:defaultDnsSettings});assert.equal(result.status,200);assert.equal(f.writes,1);
});
test('saving failure restores engine settings; manual apply failure does not reapply identical settings',async()=>{
 const f=fixture();f.store.updateDnsSettings=()=>{throw Error('disk full');};let result=await applyDnsSettings(f.store,{...f,save:true,input:{...defaultDnsSettings,enhancedMode:'redir-host'}});assert.equal(result.data.code,'DNS_SETTINGS_SAVE_FAILED');assert.equal(f.calls.length,2);
 const other=fixture();other.filter.ensure=async()=>({ok:false});result=await applyDnsSettings(other.store,other);assert.equal(result.status,502);assert.equal(other.calls.length,1);
});

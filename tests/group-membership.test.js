import test from 'node:test';import assert from 'node:assert/strict';
import {mergeGroupMembership} from '../web/src/lib/group-membership.js';import {groupMembershipKey} from '../shared/connection-groups.js';import {regionalMembers} from '../shared/geography.js';import {MihomoSupervisor} from '../server/mihomo.js';
const group={id:'us',kind:'region',enabled:true,members:[],resolvedMembers:[],regionSettings:{locations:['country:US'],fallbackId:null}};
const snapshot=(members,source=group)=>({available:true,groups:{us:{resolvedMembers:members,membershipKey:groupMembershipKey(source),fallbackAvailable:false}}});
test('live regional membership updates from existing telemetry without fetching groups or changing saved policy',()=>{
 const original=[group],next=mergeGroupMembership(original,snapshot(['subscription-node']));assert.notEqual(next,original);assert.deepEqual(next[0].resolvedMembers,['subscription-node']);assert.deepEqual(next[0].regionSettings,group.regionSettings);assert.deepEqual(group.resolvedMembers,[]);
 assert.equal(mergeGroupMembership(next,snapshot(['subscription-node'])),next);assert.deepEqual(mergeGroupMembership(next,snapshot([]))[0].resolvedMembers,[]);
});
test('unknown telemetry and membership snapshots from before a policy change are ignored',()=>{
 const original=[group];assert.equal(mergeGroupMembership(original,null),original);assert.equal(mergeGroupMembership(original,{available:false}),original);assert.equal(mergeGroupMembership(original,{available:true,groups:{us:{selectedId:'a'}}}),original);
 assert.equal(mergeGroupMembership(original,snapshot(['wrong'],{...group,regionSettings:{locations:['country:PT']}})),original);assert.equal(mergeGroupMembership([{...group,enabled:false}],snapshot(['stale']))[0].enabled,false);
});
test('subscription gateways join automatically by measured country, independent of labels and protocol; unknown exits stay excluded',()=>{
 const profiles=[{id:'sub',name:'different label',enabled:true,engine:'xray',subscriptionId:'s'},{id:'unknown',name:'🇺🇸 New York',enabled:true,engine:'mihomo',subscriptionId:'s'},{id:'off',enabled:false,engine:'mihomo',subscriptionId:'s'}];
 assert.deepEqual(regionalMembers(profiles,group.regionSettings,new Map([['sub',{status:'ok',countryCode:'US'}],['off',{status:'ok',countryCode:'US'}]])),['sub']);
});
test('telemetry carries the already resolved membership and policy key without another controller or geolocation query',async()=>{
 const supervisor=Object.create(MihomoSupervisor.prototype);let calls=0;supervisor.state='running';supervisor.gatewayLocations={prune:()=>{}};supervisor.collectTelemetry=async()=>{calls++;return {available:true,profiles:{},groups:{us:{}}};};
 const result=await supervisor.telemetry([],[{...group,resolvedMembers:['sub'],fallbackAvailable:true}]);assert.equal(calls,1);assert.deepEqual(result.groups.us.resolvedMembers,['sub']);assert.equal(result.groups.us.membershipKey,groupMembershipKey(group));assert.equal(result.groups.us.fallbackAvailable,true);
});

import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {gatewayWarning,gatewayWarnings,groupWarnings,routeWarning,subscriptionWarnings} from '../web/src/lib/connection-warnings.js';
const profiles=[{id:'a',engine:'mihomo',enabled:true},{id:'b',engine:'mihomo',enabled:true},{id:'off',enabled:false},{id:'direct',engine:'direct'},{id:'wrapped',gatewayId:'off'}];
const groups=[{id:'g',members:['a','b']},{id:'outer',members:['g']},{id:'empty',members:[]},{id:'disabled',members:['a'],enabled:false}];
const metric=(a='ok',b='error',selected='a')=>({available:true,profiles:{a:{available:true,httpStatus:a,download:0},b:{available:true,httpStatus:b,download:0}},groups:{g:{selectedId:selected},outer:{selectedId:selected}}});
const codes=rows=>rows.map(row=>row.code);
test('gateway warnings distinguish off, missing, wrapped and confirmed probe failures from idle/unknown',()=>{
 assert.equal(gatewayWarning(profiles[0],profiles,metric()),null);assert.equal(gatewayWarning(profiles[0],profiles,null),null);
 for(const state of ['checking','unmeasured'])assert.equal(gatewayWarning(profiles[0],profiles,metric(state)),null);
 assert.equal(gatewayWarning(profiles[1],profiles,metric()).code,'probeFailed');assert.equal(gatewayWarning(profiles[2],profiles,null).code,'gatewayDisabled');assert.equal(gatewayWarning(undefined).code,'missing');assert.equal(gatewayWarning(profiles[4],profiles,null).code,'wrapUnavailable');
 const p={id:'cycle',gatewayId:'cycle'};assert.equal(gatewayWarning(p,[p],null).code,'wrapCycle');
 assert.equal(gatewayWarning({...profiles[2],automaticActive:true},profiles,{available:true,profiles:{off:{httpStatus:'ok'}}}),null);
 assert.equal(gatewayWarning(profiles[0],profiles,{available:true,profiles:{a:{available:false}}}).code,'connectionFailed');
});
test('gateway usage includes enabled routes, nested/dynamic groups, reserve and tunnel dependencies, waits for usage data',()=>{
 const list=[...profiles,{id:'unused'},{id:'region-member'},{id:'reserve'},{id:'group-member'},{id:'tunnel-parent'}],membership=[...groups,{id:'regional',members:[],resolvedMembers:['region-member'],kind:'region',regionSettings:{fallbackId:'reserve'}},{id:'parent',members:['child']},{id:'child',members:['group-member']}];list.push({id:'tunnel',gatewayId:'tunnel-parent'});
 const routes={groups:[{routeId:'a'},{routeId:'unused',enabled:0}],devices:[{routeId:'tunnel'}]};
 const warnings=gatewayWarnings(list,membership,routes,null);
 for(const id of ['a','b','region-member','reserve','group-member','tunnel-parent','tunnel','direct'])assert.ok(!codes(warnings.get(id)).includes('unused'),id);
 assert.deepEqual(warnings.get('off'),[]);assert.ok(codes(warnings.get('unused')).includes('unused'));assert.deepEqual(gatewayWarnings([{id:'new'}],[],null,null).get('new'),[]);
});
test('groups explain disabled, empty, cyclic, all unavailable, selected path, partial membership, reserve and control checks',()=>{
 assert.deepEqual(codes(groupWarnings(groups[3],profiles,groups,null)),[]);assert.deepEqual(codes(groupWarnings(groups[2],profiles,groups,null)),['groupEmpty']);
 assert.deepEqual(codes(groupWarnings(groups[0],profiles,groups,metric('error','error'))),['groupUnavailable']);
 assert.deepEqual(codes(groupWarnings(groups[0],profiles,groups,metric('error','ok'))),['selectedUnavailable']);
 assert.deepEqual(codes(groupWarnings(groups[1],profiles,groups,metric())),['someMembersUnavailable']);
 const cycle={id:'cycle',members:['cycle']};assert.deepEqual(codes(groupWarnings(cycle,profiles,[cycle],null)),['groupCycle']);
 const data=metric();data.groups.g.fallbackActive=true;assert.ok(codes(groupWarnings(groups[0],profiles,groups,data)).includes('reserveActive'));
 data.groups.g.controlCheck={state:'error'};assert.ok(codes(groupWarnings(groups[0],profiles,groups,data)).includes('groupControlFailed'));
 assert.deepEqual(codes(groupWarnings(groups[0],profiles,groups,metric('checking','checking'))),[]);
 assert.deepEqual(codes(groupWarnings(groups[0],profiles,[groups[0]],null,{routes:{}})),['unusedGroup']);
 assert.deepEqual(groupWarnings(groups[0],profiles,groups,null,{routes:{devices:[{routeId:'g'}]}}),[]);
});
test('rules support groups and block; healthy reserve or partial members do not mean the rule fails',()=>{
 assert.equal(routeWarning('block',profiles,groups,null),null);assert.equal(routeWarning('off',profiles,groups,null).code,'gatewayDisabled');assert.equal(routeWarning('missing',profiles,groups,null).code,'missing');assert.equal(routeWarning('g',profiles,groups,metric()),null);
 assert.equal(routeWarning('g',profiles,groups,metric('error','error')).code,'groupUnavailable');assert.equal(routeWarning('wrapped',profiles,groups,null).code,'wrapUnavailable');
});
test('subscriptions warn on update/missing/empty/off/confirmed unavailable nodes, not paused scheduling or idle',()=>{
 const source={id:'s',count:2,configCount:2,enabled:true},members=profiles.slice(0,2).map(p=>({...p,subscriptionId:'s'}));
 assert.deepEqual(subscriptionWarnings({...source,enabled:false,error:'failed',missing:1},members,metric('error','error')),[]);assert.deepEqual(subscriptionWarnings(source,members,null),[]);assert.deepEqual(subscriptionWarnings(source,members,metric('ok','ok')),[]);
 assert.deepEqual(codes(subscriptionWarnings({...source,error:'sensitive URL must not be exposed',missing:1},members,null)),['subscriptionUpdateFailed','subscriptionMissing']);
 assert.deepEqual(codes(subscriptionWarnings(source,members.map(p=>({...p,enabled:false})),null)),['subscriptionDisabled']);
 assert.deepEqual(codes(subscriptionWarnings(source,members,metric('error','error'))),['subscriptionUnavailable']);assert.deepEqual(codes(subscriptionWarnings(source,members,metric())),['subscriptionPartial']);
 assert.deepEqual(codes(subscriptionWarnings({...source,count:0,configCount:0},[],null)),['subscriptionEmpty']);
});
test('independent warnings accumulate without exposing raw subscription errors or classifying paused updates as a failure',()=>{
 const row={...profiles[0],subscriptionMissing:true},list=[row];
 assert.deepEqual(codes(gatewayWarnings(list,[],{groups:[],devices:[]},metric('error')).get('a')),['probeFailed','gatewayMissingFromSubscription','unused']);
 const warning=subscriptionWarnings({id:'s',configCount:0,error:'private token',missing:2,enabled:true},[],null);
 assert.deepEqual(codes(warning),['subscriptionUpdateFailed','subscriptionMissing','subscriptionEmpty']);assert.ok(!JSON.stringify(warning).includes('private token'));
});
test('all warning codes have complete translations with matching parameters',()=>{
 const locales=['en','ru','zh-CN'].map(lang=>JSON.parse(readFileSync(new URL('../web/src/locales/'+lang+'.json',import.meta.url))));
 const keys=Object.keys(locales[0]).filter(k=>k.startsWith('connectionWarning.'));
 for(const key of keys)for(const dictionary of locales){assert.ok(dictionary[key],key);assert.deepEqual((dictionary[key].match(/\{\w+\}/g)||[]).sort(),(locales[0][key].match(/\{\w+\}/g)||[]).sort());}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {FilterPolicy} from '../server/filter-policy.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';

test('AdGuard blocks retain DNS priority while mihomo follows visible row order',async()=>{
 const store=new Store(':memory:');let dns=[];
 const policy=new FilterPolicy(store,{userRules:async()=>dns,reconcileUserRules:async(previous,desired)=>{dns=desired;}});
 try {
  const direct=store.profiles().find(p=>p.engine==='direct');
  const broad=await policy.change(()=>store.addRouteGroup({name:'Zone',entries:['ru','com'],routeId:'block'}));
  const specific=await policy.change(()=>store.addRouteGroup({name:'Exception',entries:['example.ru'],routeId:direct.id}));
  assert.ok(dns.includes('||ru^'));
  assert.deepEqual(store.routeGroups().map(g=>g.id),[broad.id,specific.id]);
  assert.ok(dns.includes('||ru^'),'blocking is unconditional before routing');
  const config=buildMihomoConfig(defaultDnsSettings,{}, {profiles:store.profiles(),configs:[],groups:store.routeGroups(),devices:[]});
  assert.ok(config.indexOf('DOMAIN-SUFFIX,ru,REJECT')<config.indexOf('DOMAIN-SUFFIX,example.ru,DIRECT'));
  assert.throws(()=>store.moveRouteGroup(broad.id,'down'),/fixed priority/);
  store.moveRouteGroup(specific.id,'up');
  const reordered=buildMihomoConfig(defaultDnsSettings,{}, {profiles:store.profiles(),configs:[],groups:store.routeGroups(),devices:[]});
  assert.ok(reordered.indexOf('DOMAIN-SUFFIX,ru,REJECT')<reordered.indexOf('DOMAIN-SUFFIX,example.ru,DIRECT'));
  assert.ok(dns.includes('||ru^'));
  assert.throws(()=>store.moveRouteGroup(specific.id,'invalid'));
  assert.throws(()=>store.moveRouteGroup('missing','up'));
 }finally{store.close();}
});

test('old database migrates block priority once and retains manual order after reopening',async()=>{
 const {mkdtempSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const folder=mkdtempSync(join(tmpdir(),'fg-order-')),path=join(folder,'db.sqlite');let store;
 try{
  store=new Store(path);const direct=store.profiles().find(p=>p.engine==='direct');
  const ordinary=store.addRouteGroup({name:'Direct',entries:['ru'],routeId:direct.id});
  const block=store.addRouteGroup({name:'Block',entries:['example.ru'],routeId:'block'});
  store.saveFilterRuleState({...store.filterRuleState(),bottomPriority:false});store.db.exec('ALTER TABLE route_groups DROP COLUMN position');store.close();
  store=new Store(path);assert.deepEqual(store.routeGroups().map(g=>g.id),[block.id,ordinary.id]);
  store.moveRouteGroup(ordinary.id,'down');store.close();
  store=new Store(path);assert.deepEqual(store.routeGroups().map(g=>g.id),[block.id,ordinary.id]);
 }finally{store?.close();rmSync(folder,{recursive:true,force:true});}
});

test('upper rules win and moving changes both runtime priority and ownership',()=>{
 const store=new Store(':memory:');try{
 const direct=store.profiles().find(p=>p.engine==='direct'),a=store.addRouteGroup({name:'Zone',entries:['com'],routeId:direct.id}),b=store.addRouteGroup({name:'Specific',entries:['example.com'],routeId:direct.id});
 const render=()=>buildMihomoConfig(defaultDnsSettings,{}, {profiles:store.profiles(),configs:[],groups:store.routeGroups(),devices:[]});
 assert.ok(render().indexOf('DOMAIN-SUFFIX,com,DIRECT')<render().indexOf('DOMAIN-SUFFIX,example.com,DIRECT'));
 store.moveRouteGroup(b.id,'up');assert.ok(render().indexOf('DOMAIN-SUFFIX,example.com,DIRECT')<render().indexOf('DOMAIN-SUFFIX,com,DIRECT'));
 }finally{store.close();}
});

test('device routes override domain and IP routes after global blocks, including IPv6 and UDP fallback guards',()=>{
 let owners;
 const yaml=buildMihomoConfig(defaultDnsSettings,{onRuleOwners:value=>owners=value},{profiles:[{id:'direct',engine:'direct'},{id:'proxy',engine:'mihomo'}],configs:[{profile_id:'proxy',engine:'mihomo',config:JSON.stringify({type:'socks5',server:'192.0.2.1',port:1080,udp:false})}],devices:[{id:'v4',identifier:'10.20.0.115',routeId:'proxy'},{id:'v6',identifier:'2001:db8::115',routeId:'proxy'},{id:'off',identifier:'10.20.0.116',routeId:'direct',enabled:false}],groups:[{id:'domain',entries:['example.com'],routeId:'direct'},{id:'ip',entries:['203.0.113.1'],routeId:'direct'},{id:'block',entries:['blocked.example'],routeId:'block'}]});
 const block=yaml.indexOf('DOMAIN-SUFFIX,blocked.example,REJECT'),v4=yaml.indexOf('SRC-IP-CIDR,10.20.0.115/32,p-proxy-grp'),v6=yaml.indexOf('SRC-IP-CIDR,2001:db8::115/128,p-proxy-grp'),domain=yaml.indexOf('DOMAIN-SUFFIX,example.com,DIRECT'),ip=yaml.indexOf('IP-CIDR,203.0.113.1/32,DIRECT');
 assert.ok(block<v4 && v4<v6 && v6<domain && v6<ip);
 const guard=yaml.indexOf('AND,((NETWORK,udp),(SRC-IP-CIDR,10.20.0.115/32)),REJECT');assert.ok(v4<guard && guard<domain && guard<ip);
 assert.ok(!yaml.includes('10.20.0.116'));
 assert.deepEqual(owners.map(row=>row?.kind||null),['groups','devices','devices','devices','devices','groups','groups',null]);
});

test('relative row placement is atomic, preserves hidden rows and rejects fixed/missing targets',()=>{
 const store=new Store(':memory:');try{const direct=store.profiles().find(p=>p.engine==='direct'),block=store.addRouteGroup({name:'Pinned',entries:['blocked.example'],routeId:'block'}),a=store.addRouteGroup({name:'A',entries:['a.example'],routeId:direct.id}),hidden=store.addRouteGroup({name:'Hidden',entries:['hidden.example'],routeId:direct.id}),b=store.addRouteGroup({name:'B',entries:['b.example'],routeId:direct.id}),c=store.addRouteGroup({name:'C',entries:['c.example'],routeId:direct.id});
 const ids=()=>store.routeGroups().map(row=>row.id);store.placeRouteGroup(c.id,a.id,'before');assert.deepEqual(ids(),[block.id,c.id,a.id,hidden.id,b.id]);store.placeRouteGroup(c.id,b.id,'after');assert.deepEqual(ids(),[block.id,a.id,hidden.id,b.id,c.id]);const before=ids();for(const args of [[block.id,a.id,'before'],[a.id,block.id,'after'],[a.id,'missing','before'],[a.id,b.id,'invalid']])assert.throws(()=>store.placeRouteGroup(...args));assert.deepEqual(ids(),before);store.placeRouteGroup(a.id,a.id,'before');assert.deepEqual(ids(),before);store.moveRouteGroup(c.id,'up');assert.deepEqual(ids(),[block.id,a.id,hidden.id,c.id,b.id]);
 }finally{store.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {computed,ref,nextTick} from 'vue';
import {Store} from '../server/store.js';
import {GatewaySubscriptions} from '../server/gateway-subscriptions.js';
import {FilterPolicy} from '../server/filter-policy.js';
import {createTableBulk,validateBulkInput} from '../server/table-bulk.js';
import {bulkDeletionOrder,bulkCapabilities,bulkClientId} from '../shared/table-bulk.js';
import {useTableSelection} from '../web/src/composables/useTableSelection.js';
import {createServer} from '../server/index.js';
async function fixture(action){const dir=mkdtempSync(join(tmpdir(),'fg-bulk-')),store=new Store(':memory:');let rules=[],applies=0,fail=false;const subscriptions=new GatewaySubscriptions(store,{stateDir:dir}),filter={userRules:async()=>rules,reconcileUserRules:async(_,next)=>{rules=next;}},filterPolicy=new FilterPolicy(store,filter);const bulk=createTableBulk({store,subscriptions,filterPolicy,serialize:action=>action(),apply:async()=>{applies++;if(fail)throw Error('Fixture apply rejection');}});try{await action({store,subscriptions,filterPolicy,bulk,applies:()=>applies,fail:()=>{fail=true;}});}finally{await subscriptions.close();store.close();rmSync(dir,{recursive:true,force:true});}}
const profile=(store,name)=>store.importProfile({value:'socks5://127.0.0.1:1080#'+name});

test('selection toggles, selects eligible IDs, prunes filtered/deleted rows and protects builtins',async()=>{
 const rows=ref([{id:'direct',engine:'direct',builtin:true},{id:'tor',engine:'tor',builtin:true},{id:'custom',engine:'mihomo',enabled:false}]),selection=useTableSelection(computed(()=>rows.value),'profiles');
 selection.toggle();selection.setAll(true);assert.deepEqual([...selection.ids],['custom']);assert.equal(selection.all,true);assert.equal(selection.actions.find(a=>a.value==='delete').disabled,false);assert.equal(selection.total,3);for(const row of rows.value.slice(0,2))selection.set(row,true);assert.deepEqual([...selection.ids],['custom']);rows.value.push({id:'second',engine:'mihomo'});assert.equal(selection.mixed,true);rows.value=rows.value.filter(row=>row.id!=='custom');await nextTick();assert.equal(selection.ids.size,0);selection.toggle();assert.equal(selection.active,false);
 for(const engine of ['direct','zapret','tor','lantern','geph','outline'])assert.deepEqual(bulkCapabilities('profiles',{engine,builtin:true}),[]);
});
test('bulk input rejects missing/duplicate/unsafe/unbounded IDs and delete order respects dependencies',()=>{
 for(const input of [{ids:[],action:'delete'},{ids:['a','a'],action:'delete'},{ids:['../x'],action:'enable'},{ids:['a'],action:'other'},{ids:Array.from({length:1001},(_,i)=>''+i),action:'enable'}])assert.throws(()=>validateBulkInput(input));
 assert.deepEqual(bulkDeletionOrder([{id:'outer',ref:[]},{id:'inner',ref:['outer']}],['outer','inner'],r=>r.ref),['inner','outer']);assert.throws(()=>bulkDeletionOrder([{id:'a',ref:['b']},{id:'b',ref:['a']}],['a','b'],r=>r.ref));
});
test('gateway batch toggles with one apply, skips unchanged state and rejects every bulk action on builtins',()=>fixture(async({store,bulk,applies})=>{
 const a=profile(store,'A'),b=profile(store,'B');await bulk('profiles',{ids:[a.id,b.id],action:'disable'});assert.equal(applies(),1);assert.ok(store.profiles().filter(p=>[a.id,b.id].includes(p.id)).every(p=>!p.enabled));await bulk('profiles',{ids:[a.id,b.id],action:'disable'});assert.equal(applies(),1);
 for(const row of store.profiles().filter(p=>p.builtin))for(const action of ['enable','disable','delete','refresh']){await assert.rejects(bulk('profiles',{ids:[row.id,a.id],action}));assert.ok(store.profileSnapshot(a.id));}assert.equal(applies(),1);
}));
test('failed bulk deletion restores profiles, configs and subscription membership atomically',()=>fixture(async({store,subscriptions,bulk,fail})=>{
 const a=profile(store,'A'),b=profile(store,'B'),direct=store.profiles().find(p=>p.engine==='direct');store.addRouteGroup({name:'Used',entries:['example.org'],routeId:b.id});const before=store.profileSnapshot(a.id);
 subscriptions.repository.save({id:'source',name:'Source',enabled:true,members:[{key:'a',profileId:a.id}],secrets:{url:'https://subscription.test/s'}});
 await assert.rejects(bulk('profiles',{ids:[a.id,b.id],action:'delete'}));assert.deepEqual(store.profileSnapshot(a.id),before);assert.equal(subscriptions.repository.get('source').members.length,1);
 const rule=store.routeGroups()[0];store.updateRouteGroup(rule.id,{routeId:direct.id});fail();await assert.rejects(bulk('profiles',{ids:[a.id,b.id],action:'delete'}));assert.deepEqual(store.profileSnapshot(a.id),before);assert.ok(store.profileSnapshot(b.id));assert.equal(subscriptions.repository.get('source').members.length,1);
}));
test('nested groups delete in valid order, while Auto and referenced groups are protected',()=>fixture(async({store,bulk,applies})=>{
 const a=profile(store,'A'),child=store.saveConnectionGroup(null,{name:'Child',members:[a.id]}),parent=store.saveConnectionGroup(null,{name:'Parent',members:[child.id]});await bulk('groups',{ids:[child.id,parent.id],action:'delete'});assert.equal(store.connectionGroups().length,1);assert.equal(applies(),1);await assert.rejects(bulk('groups',{ids:['builtin-auto'],action:'delete'}));
}));
test('rule batches apply once, preserve order and allow toggling but not deleting fgate.home',()=>fixture(async({store,bulk,applies})=>{
 const direct=store.profiles().find(p=>p.engine==='direct'),rules=['a.test','b.test'].map(name=>store.addRouteGroup({name,entries:[name],routeId:direct.id})),before=store.routeGroups().map(r=>r.id);await bulk('route-groups',{ids:rules.map(r=>r.id),action:'disable'});assert.equal(applies(),1);assert.deepEqual(store.routeGroups().map(r=>r.id),before);assert.ok(store.routeGroups().every(r=>!r.enabled));await bulk('route-locals',{ids:['system-fgate-home'],action:'disable'});assert.equal(store.systemLocalNameEnabled(),false);await assert.rejects(bulk('route-locals',{ids:['system-fgate-home'],action:'delete'}));
}));
test('subscription refresh deduplicates sources and reports partial results without returning configs or URLs',()=>fixture(async({store,subscriptions,bulk})=>{
 const a=profile(store,'A'),b=profile(store,'B'),c=profile(store,'C');for(const [id,ids] of [['ok',[a.id,b.id]],['bad',[c.id]]])subscriptions.repository.save({id,name:id,enabled:true,members:ids.map(profileId=>({key:profileId,profileId})),secrets:{url:'https://secret.test/token'}});
 const calls=[];subscriptions.refresh=async id=>{calls.push(id);if(id==='bad')throw Error('Fixture failure');};const result=await bulk('profiles',{ids:[a.id,b.id,c.id],action:'refresh'});assert.deepEqual(calls,['ok','bad']);assert.deepEqual(result.succeeded,[a.id,b.id]);assert.equal(result.failed[0].id,c.id);assert.ok(!JSON.stringify(result).includes('secret.test'));
}));
test('subscription bulk pause and removal preserve imported gateways without applying routes',()=>fixture(async({store,subscriptions,bulk,applies})=>{
 const a=profile(store,'A');for(const id of ['s1','s2'])subscriptions.repository.save({id,name:id,enabled:true,members:[{key:a.id,profileId:a.id}],secrets:{url:'https://subscription.test/s'}});await bulk('subscriptions',{ids:['s1','s2'],action:'disable'});assert.ok(subscriptions.list().every(s=>!s.enabled));await bulk('subscriptions',{ids:['s1','s2'],action:'delete'});assert.equal(subscriptions.list().length,0);assert.ok(store.profileSnapshot(a.id));assert.equal(applies(),0);
}));
test('gateway safety validation is batched and failure restores all enablement before apply',()=>fixture(async({store,subscriptions,filterPolicy})=>{
 const a=profile(store,'A'),b=profile(store,'B');for(const row of [a,b])store.updateProfile(row.id,{enabled:false});const verified=[],validated=[];let applies=0;
 const bulk=createTableBulk({store,subscriptions,filterPolicy,serialize:action=>action(),apply:async()=>{applies++;},verifyGateway:engine=>verified.push(engine),validateGateways:async snapshots=>{validated.push(...snapshots);throw Error('Fixture recursion rejection');}});
 await assert.rejects(bulk('profiles',{ids:[a.id,b.id],action:'enable'}),/recursion/);assert.equal(verified.length,1);assert.equal(validated.length,2);assert.equal(applies,0);assert.ok(store.profiles().filter(row=>[a.id,b.id].includes(row.id)).every(row=>!row.enabled));
}));
test('selected wrapped gateways delete child before parent with one apply',()=>fixture(async({store,bulk,applies})=>{
 const outer=profile(store,'Outer'),inner=profile(store,'Inner');store.updateProfile(inner.id,{gatewayId:outer.id});await bulk('profiles',{ids:[outer.id,inner.id],action:'delete'});assert.equal(store.profileSnapshot(outer.id),null);assert.equal(store.profileSnapshot(inner.id),null);assert.equal(applies(),1);
}));
test('an external rule reference prevents deletion of a whole selected group tree',()=>fixture(async({store,bulk})=>{
 const a=profile(store,'A'),child=store.saveConnectionGroup(null,{name:'Child',members:[a.id]}),parent=store.saveConnectionGroup(null,{name:'Parent',members:[child.id]});store.addRouteGroup({name:'Used',entries:['example.org'],routeId:child.id});const before=store.connectionGroups();await assert.rejects(bulk('groups',{ids:[parent.id,child.id],action:'delete'}));assert.deepEqual(store.connectionGroups(),before);
}));
test('busy subscription blocks a gateway batch with a single membership read',()=>fixture(async({store,subscriptions,bulk,applies})=>{
 const a=profile(store,'A'),b=profile(store,'B');subscriptions.repository.save({id:'busy',name:'Busy',enabled:true,members:[a,b].map(row=>({key:row.id,profileId:row.id})),secrets:{url:'https://subscription.test/s'}});subscriptions.busy.add('busy');let reads=0;const all=subscriptions.repository.all.bind(subscriptions.repository);subscriptions.repository.all=()=>{reads++;return all();};await assert.rejects(bulk('profiles',{ids:[a.id,b.id],action:'delete'}),/already updating/);assert.equal(reads,1);assert.equal(applies(),0);assert.ok(store.profileSnapshot(a.id));
}));
test('bulk HTTP endpoints enforce authentication, CSRF, roles and builtin protections',async()=>{
 const store=new Store(':memory:'),server=createServer(store);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';const body={ids:['builtin-auto'],action:'disable'};
 let headers={'Content-Type':'application/json'};const call=(path,method='POST',value=body,h=headers)=>fetch(base+path,{method,headers:h,body:JSON.stringify(value)});
 try{assert.equal((await call('clients/bulk','POST',{ids:['client-020000000001'],action:'unpin'})).status,401);assert.equal((await call('connection-groups/bulk')).status,401);const setup=await call('auth/setup','POST',{username:'admin',password:'Fixture password 12345'}),auth=await setup.json();headers={...headers,Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':auth.csrf};assert.equal((await call('connection-groups/bulk','POST',body,{...headers,'X-CSRF-Token':''})).status,403);assert.equal((await call('connection-groups/bulk')).status,200);
 const direct=store.profiles().find(p=>p.engine==='direct');assert.equal((await call('profiles/bulk','POST',{ids:[direct.id],action:'delete'})).status,400);assert.equal((await call('clients/bulk','POST',{ids:['client-020000000001'],action:'unpin'})).status,409);await call('users','POST',{username:'viewer',password:'Fixture password 12345',role:'viewer'});const login=await call('auth/login','POST',{username:'viewer',password:'Fixture password 12345'}),viewer=await login.json();assert.equal((await call('connection-groups/bulk','POST',body,{'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':viewer.csrf})).status,403);
 }finally{await new Promise(r=>server.close(r));await server.cleanup;store.close();}
});

test('client selection includes only pinned local clients and keeps stable MAC identities',()=>{
 const local={mac:'02:00:00:00:00:01',ip:'192.0.2.1',staticIp:'192.0.2.1'},rows=ref([{...local,id:bulkClientId(local)},{id:'dynamic',mac:'02:00:00:00:00:02'},{id:'transit',transit:true,staticIp:'192.0.2.3'},{id:'remote',remote:true,staticIp:'192.0.2.4'}]),selection=useTableSelection(rows,'clients');selection.toggle();selection.setAll(true);assert.deepEqual([...selection.ids],[bulkClientId(local)]);assert.deepEqual(selection.actions,[{value:'unpin',disabled:false}]);assert.equal(bulkClientId({...local,ip:'192.0.2.99'}),bulkClientId(local));rows.value[0].staticIp=null;assert.equal(selection.ids.size,0);
});
test('client unpin batch calls helper once, preserves tracking and rolls back helper failure',()=>fixture(async({store,subscriptions,filterPolicy})=>{
 const a={mac:'02:00:00:00:00:01',ip:'192.0.2.1',hostname:'A'},b={mac:'02:00:00:00:00:02',ip:'192.0.2.2',hostname:'B'};store.saveClientSettings({...a,trackState:true});store.saveClientSettings(b);let calls=0,fail=false;const bulk=createTableBulk({store,subscriptions,filterPolicy,serialize:a=>a(),applyClientLeases:async()=>{calls++;if(fail && calls===1)throw Error('Fixture helper failure');}}),ids=[a,b].map(bulkClientId),before=store.staticLeases();
 await assert.rejects(bulk('clients',{ids:[...ids,'missing'],action:'unpin'}));assert.equal(calls,0);assert.deepEqual(store.staticLeases(),before);await assert.rejects(bulk('clients',{ids,action:'delete'}));fail=true;await assert.rejects(bulk('clients',{ids,action:'unpin'}),/helper failure/);assert.equal(calls,2);assert.deepEqual(store.staticLeases(),before);assert.equal(store.deviceTracking().length,1);calls=0;fail=false;await bulk('clients',{ids,action:'unpin'});assert.equal(calls,1);assert.equal(store.staticLeases().length,0);assert.equal(store.deviceTracking().length,1);
}));

import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemoStore,storageKey} from '../web/demo/store.js';
const memory=()=>{const map=new Map();return {getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};};
const post=body=>({method:'POST',body:JSON.stringify(body)});
test('demo persists gateways, groups and rules and updates architecture without network requests',async()=>{
 const storage=memory(),store=createDemoStore(storage);
 const gateway=await store.api('profiles/import',post({name:'Test gateway',value:'socks5://192.0.2.77:1080'}));
 const group=await store.api('connection-groups',post({name:'Test group',members:[gateway.id]}));
 await store.api('routes/groups',post({name:'Test service',entries:['example.org'],presetIds:['github'],routeId:group.id}));
 const next=createDemoStore(storage),snapshot=await next.api('dashboard/architecture');
 const metrics=await next.api('dashboard');assert.ok(Number.isFinite(metrics.cpu.percent));assert.equal(metrics.counts.gateways,snapshot.profiles.length);
 assert.ok(snapshot.profiles.some(p=>p.id===gateway.id));assert.ok(snapshot.connectionGroups.some(g=>g.id===group.id));assert.ok(snapshot.rules.groups.some(r=>r.name==='Test service'&&r.entries.includes('github.com')));
 assert.ok((await next.api('connection-journal')).connections.some(r=>r.host==='example.org'));
 assert.ok(!(storage.getItem(storageKey)).includes('192.0.2.77'),'User configuration endpoint is not retained');
});
test('demo rejects cyclic groups and preserves state',async()=>{
 const store=createDemoStore(memory()),p=(await store.api('profiles')).find(p=>!p.builtin);
 const a=await store.api('connection-groups',post({name:'A',members:[p.id]}));
 const b=await store.api('connection-groups',post({name:'B',members:[a.id]}));
 await assert.rejects(store.api('connection-groups/'+a.id,{method:'PUT',body:JSON.stringify({members:[b.id]})}));
 assert.deepEqual((await store.api('connection-groups')).find(g=>g.id===a.id).members,[p.id]);
});
test('subscription preview and import simulate a set without downloading a URL',async()=>{
 const store=createDemoStore(memory()),before=(await store.api('profiles')).length;
 const preview=await store.api('gateway-subscriptions/preview',post({name:'Demo plan',url:'https://example.org/private-token'}));
 assert.equal(preview.records.length,3);
 await store.api('gateway-subscriptions',post({token:preview.token,selected:preview.selected.slice(0,2)}));
 const added=(await store.api('profiles')).slice(before);assert.equal(added.length,2);assert.ok(added.every(p=>p.subscriptionId&&p.enabled===false));
 assert.ok(!JSON.stringify(store.snapshot()).includes('private-token'));
});
test('demo handles old/corrupt data, search, builtins and reset',async()=>{
 const storage=memory();storage.setItem(storageKey,'broken');const store=createDemoStore(storage);
 const results=await store.api('domain-lists/search?q=googlevideo');assert.equal(results.presets[0].id,'youtube');assert.equal(results.presets[0].match,'googlevideo.com');
 await assert.rejects(store.api('connection-groups/builtin-auto',{method:'DELETE'}));
 await store.api('profiles/import',post({name:'Transient',value:'socks5://192.0.2.1:1080'}));store.reset();assert.ok(!(await store.api('profiles')).some(p=>p.name==='Transient'));
});

test('demo traffic has continuous non-periodic bursts and independent upload activity',async()=>{
 const {demoTrafficAt}=await import('../web/demo/traffic.js');
 const start=1800000000000,samples=Array.from({length:180},(_,i)=>demoTrafficAt(start+i*5000));
 assert.deepEqual(demoTrafficAt(start),demoTrafficAt(start));
 assert.ok(samples.every(s=>s.downloadRate>0&&s.uploadRate>0&&Number.isFinite(s.downloadRate)));
 assert.ok(Math.max(...samples.map(s=>s.downloadRate))>Math.min(...samples.map(s=>s.downloadRate))*5);
 assert.ok(new Set(samples.map(s=>Math.round(s.uploadRate/s.downloadRate*100))).size>10);
 const before=demoTrafficAt(start+4999),after=demoTrafficAt(start+5000);assert.ok(Math.abs(before.downloadRate-after.downloadRate)<10000,'No abrupt reset at polling boundaries');
});

test('demo ping varies over time, fills history and hides exit location while disabled',async()=>{
 let time=1800000000000;const store=createDemoStore(memory(),{now:()=>time});
 const profiles=await store.api('profiles'),p=profiles.find(p=>!p.builtin),tor=profiles.find(p=>p.engine==='tor');
 let metrics=await store.api('profiles/telemetry');assert.equal(metrics.profiles[p.id].httpHistory.length,24);
 assert.ok(new Set(metrics.profiles[p.id].httpHistory.map(s=>s.delay)).size>3);
 assert.equal(metrics.profiles[tor.id].location,null);assert.equal(metrics.profiles[tor.id].ping,null);assert.equal(metrics.profiles[tor.id].udp.status,'unsupported');
 const timestamp=metrics.profiles[p.id].measuredAt;time+=5000;metrics=await store.api('profiles/telemetry');assert.notEqual(metrics.profiles[p.id].measuredAt,timestamp);
 await store.api('profiles/'+p.id,{method:'PUT',body:JSON.stringify({enabled:false})});metrics=await store.api('profiles/telemetry');assert.equal(metrics.profiles[p.id].location,null);assert.equal(metrics.profiles[p.id].ping,null);
 const graph=await store.api('dashboard/architecture');assert.equal(graph.telemetry.profiles[p.id].location,null);
 await store.api('profiles/'+p.id,{method:'PUT',body:JSON.stringify({enabled:true})});assert.ok((await store.api('profiles/telemetry')).profiles[p.id].location.countryCode);
});

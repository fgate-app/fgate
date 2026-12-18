import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeSetupConnections,setupConnectionSelection,setupConnectionDefaults,availableSetupConnections,setupImportOutcome,setupConnectionSummary,setupImportReceipt} from '../web/src/lib/setup-connections.js';
import {createSetupConnectionsFixture} from '../web/src/fixtures/setup-connections.js';
test('only verified gateways are candidates; a failed selected gateway never falls back to direct silently',()=>{
 const rows=setupConnectionDefaults.map(row=>({...row,status:['direct','zapret'].includes(row.engine)?'available':'unavailable'}));
 assert.deepEqual(setupConnectionSelection(rows),{gateway:'builtin-dpi',availableGateways:['builtin-direct','builtin-dpi']});
 assert.equal(setupConnectionSelection(rows,'builtin-direct').gateway,'builtin-direct');assert.equal(availableSetupConnections(rows).length,2);
 rows[1].status='unavailable';assert.equal(setupConnectionSelection(rows,'builtin-dpi').gateway,'');
 assert.deepEqual(setupImportOutcome(rows,['builtin-dpi']),{pending:false,usable:0});rows[1].status='checking';assert.deepEqual(setupImportOutcome(rows,['builtin-dpi']),{pending:true,usable:0});rows[1].status='available';assert.deepEqual(setupImportOutcome(rows,['builtin-dpi']),{pending:false,usable:1});
});
test('new connections join the common list without replacing in-flight results or user choices',()=>{
 const previous=[{id:'a',engine:'xray',status:'checking',enabled:false},{id:'b',engine:'xray',status:'available',enabled:true}];
 const merged=mergeSetupConnections(previous,[{id:'a',engine:'xray',name:'A'},{id:'b',engine:'xray',name:'B',enabled:false},{id:'c',engine:'xray',name:'C',enabled:true},{id:'c',engine:'xray',name:'C',enabled:true}]);
 assert.equal(merged.length,4);assert.equal(merged[0].id,'builtin-direct');assert.equal(merged.find(row=>row.id==='a').status,'checking');assert.equal(Object.hasOwn(merged.find(row=>row.id==='b'),'enabled'),false);assert.equal(merged.find(row=>row.id==='c').status,'pending');assert.equal(Object.hasOwn(merged.find(row=>row.id==='c'),'enabled'),false);
});
test('story adapter reuses config parsing and subscription selection without retaining URLs or keys',async()=>{
 const adapter=createSetupConnectionsFixture({probeMs:1});assert.equal((await adapter.list()).length,4);
 await adapter.add({value:'socks5://192.0.2.10:1080#Imported'});assert.equal((await adapter.list()).at(-1).name,'Imported');
 const preview=await adapter.subscriptionApi('gateway-subscriptions/preview',{body:JSON.stringify({name:'Provider',url:'https://example.com/PRIVATE_SUBSCRIPTION_TOKEN'})});
 await adapter.subscriptionApi('gateway-subscriptions',{body:JSON.stringify({token:preview.token,selected:[preview.records[1].key]})});
 const rows=await adapter.list();assert.equal(rows.length,6);assert.equal(rows.at(-1).name,'Provider · USA');assert.ok(!JSON.stringify(rows).includes('PRIVATE_SUBSCRIPTION_TOKEN'));
 const controller=new AbortController();controller.abort();await assert.rejects(adapter.probe(rows[0],{signal:controller.signal}),{name:'AbortError'});
 await assert.rejects(adapter.add({value:'not a config'}));
});

test('connection guidance follows completed usable exits without treating a working proxy as no internet',()=>{
 const rows=setupConnectionDefaults.map(row=>({...row,status:'unavailable'}));
 assert.equal(setupConnectionSummary(rows),'unavailable');
 rows[0].status='available';assert.equal(setupConnectionSummary(rows),'local');
 rows[1].status='available';assert.equal(setupConnectionSummary(rows),'local');
 rows[2].status='available';assert.equal(setupConnectionSummary(rows),'gateways');
 rows[0].status='unavailable';assert.equal(setupConnectionSummary(rows),'gateways');
 rows[3].status='checking';assert.equal(setupConnectionSummary(rows),'checking');
 rows[3].status='pending';assert.equal(setupConnectionSummary(rows),'checking');
});

test('an import counts only its own additions when another import completed concurrently',()=>{
 const rows=[{id:'existing'},{id:'a'},{id:'b'}],before=new Set(['existing']);
 assert.deepEqual(setupImportReceipt(rows,before,{gatewayIds:['a','a','missing']}),{ids:['a'],addedCount:1});
 assert.deepEqual(setupImportReceipt(rows,before,{gatewayIds:['existing']}),{ids:['existing'],addedCount:0});
});

test('corrupt catalog rows are skipped; relabeling retains proof but a new revision invalidates it',()=>{
 const previous=[{id:'vpn',engine:'xray',revision:'a',name:'Old',status:'available'}];
 const same=mergeSetupConnections(previous,[null,{}, {id:'vpn',engine:'xray',revision:'a',name:'Renamed'},{id:'bad id',engine:'xray'},{id:'missing-engine'}]);
 assert.equal(same.length,2);assert.equal(same[1].status,'available');assert.equal(same[1].name,'Renamed');
 const updated=mergeSetupConnections(previous,[{id:'vpn',engine:'xray',revision:'b',name:'Renamed'}]);assert.equal(updated[1].status,'pending');
 const invalidBuiltin=mergeSetupConnections([], [{id:'builtin-direct',engine:'xray'},{id:'builtin-tor',engine:'xray'},{id:'good',engine:'xray'}]);assert.deepEqual(invalidBuiltin.map(row=>[row.id,row.engine]),[['builtin-direct','direct'],['good','xray']]);
});

test('a verified VPN wins the recommendation regardless of builtin ordering and engine',()=>{
 for(const engine of ['xray','mihomo','outline','socks5','VLESS']){
  const rows=[{id:'tor',engine:'tor',status:'available'},{id:'geph',engine:'geph',status:'available'},{id:'lantern',engine:'lantern',status:'available'},{id:'dpi',engine:'zapret',status:'available'},{id:'direct',engine:'direct',status:'available'},{id:'vpn',engine,gatewayId:'tor',status:'available'}];
  assert.equal(setupConnectionSelection(rows).gateway,'vpn');assert.equal(setupConnectionSelection([...rows].reverse()).gateway,'vpn');
 }
});
test('an imported VPN replaces the automatic builtin recommendation only after a successful check',()=>{
 const rows=[{id:'tor',engine:'tor',status:'available'},{id:'vpn',engine:'xray',status:'checking'}];assert.equal(setupConnectionSelection(rows).gateway,'tor');rows[1].status='unavailable';assert.equal(setupConnectionSelection(rows).gateway,'tor');rows[1].status='available';assert.equal(setupConnectionSelection(rows).gateway,'vpn');
 // Within one priority tier, retain list order; do not imply a speed comparison.
 rows.push({id:'vpn-2',engine:'outline',status:'available'});assert.equal(setupConnectionSelection(rows).gateway,'vpn');assert.equal(setupConnectionSelection(rows,'vpn-2').gateway,'vpn-2');
});

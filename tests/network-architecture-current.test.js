import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildNetworkArchitecture} from '../web/src/lib/network-architecture.js';
const text=readFileSync(new URL('../web/src/fixtures/network-architecture-current.json',import.meta.url),'utf8');
const snapshot=JSON.parse(text);
test('current-map fixture preserves captured topology and paths without production identities',()=>{
 assert.equal(snapshot.profiles.length,8);assert.equal(snapshot.connectionGroups.length,2);assert.equal(snapshot.rules.groups.length,12);assert.equal(snapshot.clients.length,8);assert.equal(snapshot.observations.paths.length,9);
 const graph=buildNetworkArchitecture(snapshot);assert.equal(graph.nodes.filter(n=>n.kind==='device').length,snapshot.clients.filter(c=>c.online===true).length);
 const ids=new Set(graph.nodes.map(node=>node.id));assert.equal(ids.size,graph.nodes.length);
 for(const edge of graph.edges){assert.ok(ids.has(edge.source));assert.ok(ids.has(edge.target));}
 assert.ok(graph.edges.some(edge=>edge.downloadRate>0));assert.ok(graph.nodes.some(node=>node.state==='disabled'));assert.ok(!graph.nodes.some(node=>node.kind==='device'&&node.state==='offline'));
 for(const client of snapshot.clients){assert.match(client.hostname,/^(Device|Remote client) /);if(client.mac)assert.match(client.mac,/^02:00:00:00:00:/);if(client.ip)assert.match(client.ip,/^198\.51\.100\./);}
 assert.doesNotMatch(text,/192\.168\.|10\.20\.|"password"|"secret"|"inboundUser"|"config"|"token"/);
 for(const profile of snapshot.profiles)assert.match(profile.id,/^gw-\d{5}$/);
});


test('map places enabled routes before blocks and all disabled rules last without changing routing',async()=>{
 const {buildNetworkArchitectureLayout}=await import('../web/src/lib/network-architecture-layout.js');
 const data=structuredClone(snapshot),direct=data.profiles.find(profile=>profile.engine==='direct').id;
 data.rules={groups:[{id:'block-first',routeId:'block',enabled:true},{id:'normal',routeId:direct},{id:'block-off',routeId:'block',enabled:false},{id:'unreachable',routeId:'missing'}],devices:[{id:'device',routeId:direct,identifier:'192.0.2.10'},{id:'device-block',routeId:'block',identifier:'192.0.2.11'}]};
 const before=structuredClone(data),base=buildNetworkArchitecture(data),layout=buildNetworkArchitectureLayout(data),rules=layout.nodes.filter(node=>node.kind==='rule');
 assert.deepEqual(rules.map(node=>node.id),['rule:groups:normal','rule:groups:unreachable','rule:devices:device','rule:default','rule:groups:block-first','rule:devices:device-block','rule:groups:block-off']);
 assert.ok(rules.every((node,index)=>!index || node.y>rules[index-1].y));
 assert.equal(rules.find(node=>node.id==='rule:groups:block-off').state,'disabled');
 for(const node of rules)assert.equal(node.state,base.nodes.find(original=>original.id===node.id).state);
 const ruleEdges=graph=>graph.edges.filter(edge=>edge.source.startsWith('rule:')||edge.target.startsWith('rule:'));
 assert.deepEqual(ruleEdges(layout),ruleEdges(base));assert.deepEqual(data,before);
});


test('disabled gateways and groups follow all enabled nodes while preserving module order and wiring',async()=>{
 const {buildNetworkArchitectureLayout}=await import('../web/src/lib/network-architecture-layout.js');
 const data=structuredClone(snapshot);
 data.profiles=[{id:'off-tor',name:'Off Tor',engine:'tor',enabled:false},{id:'on-tor',name:'On Tor',engine:'tor',enabled:true},{id:'off-xray',name:'Off Xray',engine:'xray',enabled:false},{id:'on-xray',name:'On Xray',engine:'xray',enabled:true},{id:'old',name:'Legacy',engine:'xray'}];
 data.connectionGroups=[{id:'off-a',name:'Off A',enabled:false,members:['on-xray']},{id:'on-a',name:'On A',enabled:true,members:['on-xray']},{id:'off-b',name:'Off B',enabled:false,members:[]},{id:'on-b',name:'On B',members:[]}];
 data.telemetry={available:true,profiles:{'on-tor':{httpStatus:'error',available:false}},groups:{}};
 const before=structuredClone(data),layout=buildNetworkArchitectureLayout(data);
 assert.deepEqual(layout.nodes.filter(node=>node.kind==='gateway').map(node=>node.id),['gateway:on-tor','gateway:on-xray','gateway:old','gateway:off-tor','gateway:off-xray']);
 assert.deepEqual(layout.nodes.filter(node=>node.kind==='gatewayGroup').map(node=>node.id),['group:on-a','group:on-b','group:off-a','group:off-b']);
 assert.equal(layout.nodes.find(node=>node.id==='gateway:on-tor').state,'error');
 assert.deepEqual(data,before);
 data.profiles[0].enabled=true;data.connectionGroups[0].enabled=true;
 const next=buildNetworkArchitectureLayout(data);
 assert.equal(next.nodes.filter(node=>node.kind==='gateway')[0].id,'gateway:off-tor');
 assert.equal(next.nodes.filter(node=>node.kind==='gatewayGroup')[0].id,'group:off-a');
 assert.deepEqual(next.edges.map(edge=>[edge.source,edge.target]),layout.edges.map(edge=>[edge.source,edge.target]));
});

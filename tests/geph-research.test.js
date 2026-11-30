import test from 'node:test';import assert from 'node:assert/strict';
import {gephLogEvidence,gephSessionEvidence,freeGephExits,connectedFreeGephExit} from './helpers/geph-research.js';
test('Geph research evidence never exports credentials, endpoint addresses or raw messages',()=>{
 const secret='private-test-token',logs=[{fields:{message:'CONN TOKEN',token:secret}},{fields:{message:'exit route obtained: cookie='+secret}},{fields:{message:'response received through http',host:'private.example'}}].map(JSON.stringify);
 const evidence={...gephLogEvidence(logs),...gephSessionEvidence({state:'Connected',sessions:[{bridge:'192.0.2.1:443',exit:{country:'DE'},protocol:'sosistab3+tcp'}]})};
 assert.equal(evidence.connected,true);assert.equal(evidence.exitRoute,true);assert.deepEqual(evidence.sessions,[{bridge:true,country:'DE',transports:['sosistab3','tcp']}]);assert.ok(!JSON.stringify(evidence).includes(secret));assert.ok(!JSON.stringify(evidence).includes('192.0.2.1'));
 assert.equal(gephLogEvidence(['invalid']).brokerRequest,false);assert.equal(gephSessionEvidence({state:'Connecting'}).connected,false);
});
test('only broker-advertised free country exits are selected for the research matrix',()=>{
 const status={Ok:{exits:{a:['key',{country:'DE'},{allowed_levels:['Free']}],b:['key',{country:'US'},{allowed_levels:['Plus']}],c:['key',{country:'invalid'},{allowed_levels:['Free']}]}}};assert.deepEqual(freeGephExits(status),[{hostname:'a',country:'DE'}]);
});

test('allow_direct pairs pin the actually connected free exit, not the first advertised hostname',()=>{
 const status={exits:{first:['key',{country:'CA',c2e_listen:'192.0.2.1:1'},{allowed_levels:['Free']}],working:['key',{country:'LT',c2e_listen:'192.0.2.2:2'},{allowed_levels:['Free']}]}};
 assert.deepEqual(connectedFreeGephExit(status,{sessions:[{exit:{c2e_listen:'192.0.2.2:2'}}]}),{hostname:'working',country:'LT'});assert.equal(connectedFreeGephExit(status,{}),null);
});

test('shared authentication cache logs cannot leak evidence from an earlier trial',()=>{
 const logs=[{timestamp:'2026-11-30T00:00:00Z',fields:{message:'CONN TOKEN'}},{timestamp:'2026-11-30T00:01:01Z',fields:{message:'failed to refresh conn token',err:'rate limited'}}].map(JSON.stringify);
 const evidence=gephLogEvidence(logs,{since:Date.parse('2026-11-30T00:01:00Z')});assert.equal(evidence.connectToken,false);assert.equal(evidence.rateLimited,true);
});

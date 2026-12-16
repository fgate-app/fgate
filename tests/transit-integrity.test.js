import test from'node:test';import assert from'node:assert/strict';import{mkdtemp,rm}from'node:fs/promises';import{tmpdir}from'node:os';import{join}from'node:path';
import{TransitNetwork}from'../server/transit-network.js';import{transitFirewallSignature}from'../server/transit-integrity.js';import{transitKernel}from'./fixtures/transit-kernel.mjs';
async function fixture(work){const dir=await mkdtemp(join(tmpdir(),'fg-integrity-')),k=transitKernel(),runtime=new TransitNetwork({run:k.run,stateDir:dir,now:()=>k.now});try{await runtime.apply({enabled:true,mode:'auto',interface:'eth0',subnets:[],returnGateway:'192.0.2.1'});await work(k,runtime);}finally{await rm(dir,{recursive:true,force:true});}}
for(const table of[16470,16471])test('repairs a completely missing table '+table+' with a stable TUN',()=>fixture(async(k,r)=>{
 k.routes.delete(table);const identity=r.tunIdentity;await r.reconcile();assert.equal(r.tunIdentity,identity);assert.equal(k.routes.get(table).length,2);assert.ok(k.routes.get(table).some(row=>row.type==='unreachable'));
}));
test('healthy fast checks never enumerate rules/firewall/sysctls or rewrite owned state',()=>fixture(async(k,r)=>{
 const start=k.calls.length;for(let i=0;i<9;i++){k.now+=3000;await r.reconcile();}const calls=k.calls.slice(start);assert.equal(calls.length,18);assert.ok(calls.every(([c,a])=>c==='ip' && (a.includes('show')||a.includes('link'))));
}));
test('full checks restore missing policy, firewall and sysctls; table contents are read tersely',()=>fixture(async(k,r)=>{
 k.rules=[];k.nft=null;k.sysctls.set('net/ipv4/ip_forward','0');k.now=30000;await r.reconcile();assert.equal(k.rules.length,2);assert.ok(k.nft);assert.equal(k.sysctls.get('net/ipv4/ip_forward'),'1');assert.ok(k.calls.some(([c,a])=>c==='nft' && a.includes('-t') && a.includes('-s')));
}));
test('a deleted rule in an existing firewall is detected; a healthy full check writes nothing',()=>fixture(async(k,r)=>{
 k.nft.nftables.pop();k.now=30000;await r.reconcile();assert.equal(k.nft.nftables.length,2);const start=k.calls.length;k.now=60000;await r.reconcile();assert.ok(!k.calls.slice(start).some(([,a])=>a.includes('-w')||a.includes('replace')||a.includes('-f')||a.includes('add')));
}));
test('foreign routing ownership is rejected and manual suspension never repairs',()=>fixture(async(k,r)=>{
 k.rules=[{priority:8970,fwmark:1,table:55}];k.now=30000;const start=k.calls.length;await assert.rejects(r.reconcile(),/priorities/);assert.equal(k.calls.length,start+1);r.config.suspended=true;await r.reconcile();assert.equal(k.calls.length,start+1);
 r.config.suspended=false;k.rules=[];k.routes.set(16471,[{dst:'default',protocol:99}]);await assert.rejects(r.reconcile(),/already in use/);
}));
test('firewall fingerprint excludes kernel handles and metadata',()=>{
 const table={table:{name:'freedomgate_transit'}};assert.equal(transitFirewallSignature(JSON.stringify({nftables:[{metainfo:{version:1}},{table:{...table.table,handle:12}}]})),transitFirewallSignature(JSON.stringify({nftables:[table]})));
});

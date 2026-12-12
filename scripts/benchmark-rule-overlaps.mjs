// Synthetic, isolated benchmark. No production configuration or network changes.
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {performance} from 'node:perf_hooks';import assert from 'node:assert/strict';
import {Store} from '../server/store.js';import {createServer} from '../server/index.js';import {RuleOverlapService} from '../server/rule-overlap-service.js';
const count=Number(process.argv[2] || 200000);assert.ok(Number.isInteger(count)&&count>=1&&count<=500000);const folder=mkdtempSync(join(tmpdir(),'fg-overlap-benchmark-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=folder;
const store=new Store(join(folder,'fixture.sqlite')),service=new RuleOverlapService(store);let server;
try{
 const direct=store.profiles().find(p=>p.engine==='direct'),first=store.addRouteGroup({name:'Synthetic collection',routeId:direct.id,entries:['example.org']}),second=store.addRouteGroup({name:'Specific site',routeId:direct.id,entries:['site0.fixture.example']});
 store.db.prepare('UPDATE route_groups SET entries=? WHERE id=?').run(JSON.stringify(Array.from({length:count},(_,i)=>`site${i}.fixture.example`)),first.id);
 server=createServer(store);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port+'/api/health';await fetch(url);
 const memoryBefore=process.memoryUsage(),start=performance.now();assert.equal(service.status().state,'checking');const scheduleMs=performance.now()-start,job=service.pending;let done=false;job.finally(()=>{done=true;});const latency=[];
 while(!done){const begin=performance.now();assert.equal((await fetch(url)).status,200);latency.push(performance.now()-begin);await new Promise(resolve=>setTimeout(resolve,20));}
 const result=service.status();assert.equal(result.state,'ready');assert.equal(result.warnings[second.id].kind,'full');const elapsedMs=performance.now()-start;for(let i=0;i<100;i++)assert.equal(service.status().state,'ready');assert.equal(service.pending,job);latency.sort((a,b)=>a-b);
 console.log(JSON.stringify({entries:count,scheduleMs,workerElapsedMs:elapsedMs,httpSamples:latency.length,httpP95Ms:latency[Math.min(latency.length-1,Math.floor(latency.length*.95))],httpMaxMs:latency.at(-1),mainRssBefore:memoryBefore.rss,mainRssAfter:process.memoryUsage().rss,cacheReused:true,workerHeapLimitMiB:256,workerTimeoutMs:15000},null,2));
}finally{service.close();if(server){await new Promise(resolve=>server.close(resolve));await server.cleanup;}store.close();rmSync(folder,{recursive:true,force:true});if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;}

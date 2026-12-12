import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Store} from '../server/store.js';import {RuleOverlapService} from '../server/rule-overlap-service.js';
test('one job per revision; stale work, waiting compilation and failure cannot publish old warnings',async()=>{
 const store=new Store(':memory:'),jobs=[];const service=new RuleOverlapService(store,{run:(command,args,options)=>new Promise(resolve=>jobs.push({options,resolve}))});
 try{
  const a=store.addRouteGroup({name:'A',entries:['com'],routeId:'block'}),b=store.addRouteGroup({name:'B',entries:['youtube.com'],routeId:'block'});
  assert.equal(service.status().state,'checking');const first=service.pending;service.status();assert.equal(jobs.length,1);const revision=service.revision();
  store.updateRouteGroup(b.id,{name:'Updated B'});assert.equal(service.revision(),revision);assert.equal(service.status().state,'checking');assert.equal(jobs.length,1);store.updateRouteGroup(b.id,{entries:['youtube.com','googlevideo.com']});assert.equal(service.status().state,'checking');assert.equal(jobs[0].options.signal.aborted,true);
  jobs[0].resolve({exitCode:0,value:{revision,warnings:{old:{}}}});await first;assert.equal(service.status().state,'checking');assert.equal(jobs.length,2);
  jobs[1].resolve({exitCode:0,value:{revision:service.revision(),warnings:{[b.id]:{kind:'full',earlierIds:[a.id],examples:['youtube.com']}}}});await service.pending;
  assert.equal(service.status().state,'ready');assert.ok(service.status().warnings[b.id]);assert.equal(service.status({ready:false}).state,'waiting');assert.equal(service.status().state,'ready');assert.equal(jobs.length,2);
  store.setRouteEnabled('groups',a.id,false);service.status();jobs[2].resolve({exitCode:1,value:{}});await service.pending;assert.equal(service.status().state,'unavailable');service.status();assert.equal(jobs.length,3);
 }finally{service.close();store.close();}
});
test('real low-priority worker reads a consistent file snapshot; warnings never enter a configuration backup table',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-overlap-worker-')),store=new Store(join(dir,'fixture.sqlite')),service=new RuleOverlapService(store);
 try{const first=store.addRouteGroup({name:'Google',entries:['youtube.com'],routeId:'block'}),second=store.addRouteGroup({name:'YouTube',entries:['www.youtube.com'],routeId:'block'});assert.equal(service.status().state,'checking');await service.pending;const result=service.status();assert.equal(result.state,'ready');assert.equal(result.warnings[second.id].kind,'full');assert.deepEqual(result.warnings[second.id].earlierIds,[first.id]);assert.deepEqual(Object.keys(result.warnings),[second.id]);}
 finally{service.close();store.close();rmSync(dir,{recursive:true,force:true});}
});

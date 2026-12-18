// Run only in a fresh Linux network namespace with loopback up.
import assert from'node:assert/strict';import{mkdtemp,rm}from'node:fs/promises';import{tmpdir}from'node:os';import{join}from'node:path';
import{MihomoSupervisor}from'../server/mihomo.js';import{AdGuardSupervisor}from'../server/adguard.js';import{serviceRecovery}from'../server/service-recovery.js';import{defaultDnsSettings}from'../server/dns-resolvers.js';import{requestLoopbackDns}from'../server/loopback-dns.js';import{parseRcode}from'../server/dns-probe.js';
const dir=await mkdtemp(join(tmpdir(),'fg-services-recovery-')),supervisor=new MihomoSupervisor({stateDir:dir}),filter=new AdGuardSupervisor({stateDir:dir}),jobs=[];
const wait=async predicate=>{for(let i=0;i<200;i++){if(await predicate())return;await new Promise(r=>setTimeout(r,100));}throw Error('Recovery deadline exceeded.');};
filter.setSettingsResolver(()=>({protectionEnabled:false}));
try{
 assert.equal((await supervisor.restore(defaultDnsSettings)).ok,true);assert.equal((await filter.restore()).ok,true);
 for(const service of[supervisor,filter]){
  const job=serviceRecovery(service,{delays:[20,50,100],run:context=>service===supervisor?supervisor.restore(defaultDnsSettings,{recovery:true,...context}):filter.ensure({recovery:true,...context})});jobs.push(job);
  const pid=service.process.pid;process.kill(pid,'SIGTERM');await wait(()=>service.process?.pid!==pid&&service.status().state==='running'&&job.state==='ready');assert.equal(parseRcode(await requestLoopbackDns(53053,'fixture.test')),0);assert.equal(filter.status().protectionEnabled,false);
  await service.stop();await new Promise(r=>setTimeout(r,100));assert.equal(service.process,null);assert.equal(service.status().state,'stopped');assert.equal(service.recoveryWanted,false);job.request();assert.equal(job.timer,null);
  assert.equal((await(service===supervisor?supervisor.restore(defaultDnsSettings):filter.restore())).ok,true);
 }
 console.log('PASS: real mihomo/AdGuard recover after SIGTERM, DNS replies resume, manual stops remain stopped, explicit starts work.');
}finally{for(const job of jobs)job.stop();await Promise.allSettled([supervisor.stop(),filter.stop()]);await rm(dir,{recursive:true,force:true});}

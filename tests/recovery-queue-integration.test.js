import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {MihomoSupervisor} from '../server/mihomo.js';import {AdGuardSupervisor} from '../server/adguard.js';import {defaultDnsSettings} from '../server/dns-resolvers.js';
test('queued Mihomo/AdGuard recovery never overrides manual stop or invalidated generation',async()=>{
 const stateDir=await mkdtemp(join(tmpdir(),'fg-recovery-queue-'));
 try{for(const kind of ['mihomo','adguard'])for(const stop of [true,false]){
  const service=kind==='mihomo'?new MihomoSupervisor({binary:'/missing/engine',stateDir}):new AdGuardSupervisor({binary:'/missing/engine',stateDir});service.state='stopped';service.recoveryWanted=true;let release,current=true;service.queue=new Promise(resolve=>release=resolve);
  const options={recovery:true,isCurrent:()=>current},pending=kind==='mihomo'?service.restore(defaultDnsSettings,options):service.restore(options);let stopped;
  if(stop)stopped=service.stop();else current=false;
  release();assert.equal((await pending).cancelled,true);await stopped;assert.equal(service.state,'stopped');if(stop)assert.equal(service.recoveryWanted,false);
 }}finally{await rm(stateDir,{recursive:true,force:true});}
});

import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {parse,stringify} from 'yaml';
import {buildMihomoConfig} from './mihomo.js';
import {defaultDnsSettings} from './dns-resolvers.js';
import {moduleBinary} from './module-paths.js';
import {XraySupervisor,unusedPort} from './xray.js';
import {SsRelaySupervisor} from './ss-relay.js';
import {probeGatewayLocation} from './gateway-location.js';
import {stopManagedProcess} from './managed-process.js';

// Use normal config generation and native adapters, in a private process without
// TUN, DNS interception, public listeners or any changes to saved gateways.
export function subscriptionProbeConfig(snapshot,{id,port,username,password,egress,bridges={}}){
 const profile={...snapshot.profile,id,enabled:true,gatewayId:null},config={...snapshot.config,profile_id:id};
 const generated=parse(buildMihomoConfig(defaultDnsSettings,{mixedPort:0,controllerPort:0},{profiles:[profile],configs:[config],groups:[],devices:[],bridges}));
 const tag='p-'+id.slice(0,8);
 if(!generated.proxies?.some(p=>p.name===tag))throw Error('Subscription gateway transport is unavailable.');
 if(!bridges[id])for(const proxy of generated.proxies)proxy['dialer-proxy']='subscription-egress';
 generated.proxies.push({name:'subscription-egress',type:'socks5',server:'127.0.0.1',port:egress.port,username:egress.username,password:egress.password,udp:false});
 generated.tun={enable:false};generated.dns={enable:false};generated['mixed-port']=0;delete generated['external-controller'];delete generated.secret;
 generated.listeners=[{name:'subscription-location',type:'mixed',listen:'127.0.0.1',port,users:[{username,password}],proxy:tag}];
 generated.rules=['MATCH,REJECT'];return generated;
}
async function waitPort(port,child,signal){
 for(let i=0;i<40;i++){
  if(signal.aborted || child.exitCode!==null)throw Error('Subscription gateway probe stopped.');
  const open=await new Promise(resolve=>{const socket=net.connect({host:'127.0.0.1',port,timeout:100});const done=value=>{socket.destroy();resolve(value);};socket.once('connect',()=>done(true));socket.once('error',()=>done(false));socket.once('timeout',()=>done(false));});
  if(open)return;await new Promise(r=>setTimeout(r,100));
 }
 throw Error('Subscription gateway probe did not start.');
}
export function createSubscriptionLocationProbe({egressFor,probe=probeGatewayLocation,binary=moduleBinary('mihomo','mihomo','/opt/freedomgate/modules/mihomo/current/mihomo'),createXray=options=>new XraySupervisor(options),createOutline=options=>new SsRelaySupervisor(options),spawnProcess=spawn}={}){
 return async(snapshot,{signal}={})=>{
  const egress=egressFor?.();if(!egress)throw Error('Subscription probe egress is unavailable.');
  const abort=AbortSignal.any([AbortSignal.timeout(30000),...(signal?[signal]:[])]);
  if(abort.aborted)throw Error('Subscription location check cancelled.');
  const dir=mkdtempSync(join(tmpdir(),'fg-subscription-location-')),id=randomUUID(),username='fg-geo',password=randomBytes(24).toString('hex');let child,worker,prepared;
  try{
   const row={...snapshot.config,profile_id:id,wrapEndpoint:{...egress,remoteDns:true}};
   if(row.engine==='xray')worker=createXray({stateDir:dir});
   else if(row.engine==='outline')worker=createOutline({stateDir:dir});
   if(worker){prepared=await worker.prepare([row]);await prepared.commit();}
   if(abort.aborted)throw Error('Subscription location check cancelled.');
   const port=await unusedPort(),config=subscriptionProbeConfig(snapshot,{id,port,username,password,egress,bridges:prepared?.bridges});
   const path=join(dir,'config.yaml');writeFileSync(path,stringify(config),{mode:0o600});
   child=spawnProcess(binary,['-d',dir,'-f',path],{stdio:'ignore'});
   let spawnFailed=false;child.once('error',()=>{spawnFailed=true;});
   await waitPort(port,child,abort);if(spawnFailed)throw Error('Subscription gateway probe failed.');
   return await probe({port,secret:password,username,timeoutMs:8000},{signal:abort});
  }finally{await stopManagedProcess(child);await worker?.stop();await prepared?.rollback();rmSync(dir,{recursive:true,force:true});}
 };
}

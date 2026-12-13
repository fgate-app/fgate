import {isIP} from 'node:net';
import {dnsIdentityProfile,summarizeDnsIdentity} from '../shared/dns-identity.js';
import {dnsMatrixProviders} from './dns-matrix-catalog.js';
import {requestGatewayDns,allocateSourcePort} from './gateway-dns-matrix.js';
import {diagnosticPath} from './gateway-diagnostics.js';

export function dnsIdentityAnswers(answers,domain){
 const names=new Set([domain]);
 for(let depth=0;depth<16;depth++){let added=false;for(const row of answers || [])if(row.type==='CNAME' && names.has(row.name) && typeof row.value==='string' && !names.has(row.value)){names.add(row.value);added=true;}if(!added)break;}
 const addresses=[...new Set((answers || []).filter(row=>row.type==='A' && names.has(row.name) && isIP(row.value)===4).map(row=>row.value))];
 return addresses.length<=16?addresses:[];
}

export async function diagnoseDnsIdentity({id,profiles,endpoint,profile,providers,family=4,signal,isCurrent=()=>true,observe,request=requestGatewayDns,allocatePort=allocateSourcePort}){
 const selectedProfile=dnsIdentityProfile(profile);
 if(!selectedProfile)throw Error('Select a DNS identity profile.');
 if(!endpoint)throw Error('The selected gateway listener is unavailable.');
 const selected=dnsMatrixProviders(providers,family),path=diagnosticPath(profiles,id),expired=new AbortController(),changed=new AbortController();
 const combined=AbortSignal.any([expired.signal,changed.signal,...(signal?[signal]:[])]),timer=setTimeout(()=>expired.abort(),10000);timer.unref?.();
 const current=()=>{try{return isCurrent();}catch{return false;}};
 const check=()=>{if(!current())changed.abort();};check();const watcher=setInterval(check,100);watcher.unref?.();
 const report={version:1,profile:selectedProfile.id,domain:selectedProfile.domain,path,providers:selected.map(({id,name})=>({id,name})),attempts:[],limits:{requestsPerResolver:2,maxResolvers:4,selectedResolvers:selected.length,budgetSeconds:10,transports:['udp','doh']}};
 const jobs=selected.flatMap(provider=>['udp','doh'].map(transport=>({provider,transport})));
 try{
  const settled=await Promise.allSettled(jobs.map(async({provider,transport})=>{
   const target=provider.endpoints[transport],base={provider:provider.id,transport,address:target.address,port:target.port,qtype:'A',repeat:1,state:'unavailable',recursiveEgress:[],pathObservation:{state:'unavailable'}};
   let observer,raw;
   try{
    signal?.throwIfAborted();check();combined.throwIfAborted();
    if(!target.address)return {...base,reason:'resolver-ipv6-unavailable'};
    const network=transport==='udp'?'udp':'tcp',localPort=await allocatePort(network,{signal:combined});check();combined.throwIfAborted();
    if(!observe)return {...base,reason:'observer-unavailable'};
    observer=await observe({endpoint,url:`https://${family===6?'['+target.address+']':target.address}:${target.port}/`,localPort,network,signal:combined});
    check();combined.throwIfAborted();
    raw=await request({provider,transport,name:selectedProfile.domain,qtype:1,repeat:1,proxy:{port:endpoint.port,secret:endpoint.secret,localPort}},{signal:combined});
    const pathObservation=await observer.finish({local_ip:raw.localAddress,local_port:raw.localPort});observer=null;check();combined.throwIfAborted();
    const recursiveEgress=raw.state==='ok' && raw.rcode===0 && !raw.truncated?dnsIdentityAnswers(raw.answers,selectedProfile.domain):[];
    return {...base,state:pathObservation.state==='verified' && recursiveEgress.length?raw.state:'unavailable',rcode:raw.rcode,truncated:!!raw.truncated,durationMs:raw.durationMs,failedStage:raw.failedStage,certificateVerification:transport==='doh',identityAssertionVerified:false,recursiveEgress,pathObservation,...(!recursiveEgress.length?{reason:raw.reason || 'identity-answer-unavailable'}:pathObservation.state!=='verified'?{reason:'path-unverified'}:{})};
   }catch(error){if(signal?.aborted)throw error;return {...base,reason:changed.signal.aborted?'configuration-changed':expired.signal.aborted?'budget-exhausted':'probe-unavailable'};}
   finally{await observer?.finish(raw?{local_ip:raw.localAddress,local_port:raw.localPort}:undefined);}
  }));
  if(signal?.aborted)signal.throwIfAborted();
  report.attempts=settled.map((row,index)=>row.status==='fulfilled'?row.value:{provider:jobs[index].provider.id,transport:jobs[index].transport,state:'unavailable',reason:'probe-unavailable',recursiveEgress:[],pathObservation:{state:'unavailable'}});
  check();if(changed.signal.aborted || expired.signal.aborted){report.reason=changed.signal.aborted?'configuration-changed':'budget-exhausted';if(changed.signal.aborted){report.path.configChanged=true;for(const row of report.attempts){row.state='unavailable';row.pathObservation={state:'unavailable',reason:report.reason};}}}
  return summarizeDnsIdentity(report);
 }finally{clearTimeout(timer);clearInterval(watcher);}
}

import {randomBytes,createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {runJsonWorker} from './json-worker.js';
import {diagnosticAttempt} from './gateway-diagnostics.js';
import {followDiagnosticRedirects} from './diagnostic-redirects.js';
import {diagnosticDomainUrl,normalizeDiagnosticDomains} from '../shared/diagnostic-targets.js';
import {normalizeZapretStrategy} from '../shared/zapret.js';
import {gatewayInChain} from '../shared/gateway-wrap.js';
import {resolveSetupGateway} from '../shared/setup-gateways.js';
import {diagnosticGatewaySession} from './diagnostic-gateway-session.js';
import {sendCommand,probeEndpointDns} from './network-helper.js';
import {endpointDohResolution} from './endpoint-doh.js';
import {dnsMatrixCatalog} from './dns-matrix-catalog.js';
import {waitForTor} from './tor/runtime.js';
import {waitForLantern} from './lantern/runtime.js';

export async function requestSetupStrategy(url,{strategy,signal,helper=sendCommand,resolve=probeEndpointDns,run=runJsonWorker}={}){
 const target=new URL(url);let address;
 for(const provider of dnsMatrixCatalog().defaults){signal?.throwIfAborted();try{const resolved=endpointDohResolution(target.hostname,provider,await resolve({name:target.hostname,provider},{signal}));address=resolved.addresses.find(value=>isIP(value)===4) || resolved.addresses[0];if(address)break;}catch(error){if(signal?.aborted)throw error;}}
 if(!address)throw Error('The test domain could not be resolved.');
 const lease=randomBytes(16).toString('hex');let relay;
 try{
  relay=await helper({action:'diagnostic-strategy',op:'start',lease,address,port:443,strategy:'setup-'+normalizeZapretStrategy(strategy)},{signal,timeout:18000});
  if(!relay?.ok)throw Error('The isolated DPI test is unavailable.');
  const input=`proxy = "socks5://127.0.0.1:${relay.port}"\nproxy-user = ${JSON.stringify(relay.username+':'+relay.password)}\nresolve = ${JSON.stringify(target.hostname+':443:'+(isIP(address)===6?'['+address+']':address))}\nurl = ${JSON.stringify(url)}\n`;
  const {value,exitCode}=await run('curl',['--disable','--config','-','--silent','--noproxy','','--proto','=https','--connect-timeout','4','--max-time','8','--max-filesize','1048576','--output','/dev/null','--write-out','%{json}'],{input,signal,timeoutMs:11000});
  const stats=await helper({action:'diagnostic-strategy',op:'stats',lease},{signal,timeout:2000});
  const records=stats.records || [],verified=records.length>0 && records.every(row=>row.routeVerified===true) && records.some(row=>row.sentBytes>0 && row.receivedBytes>0);
  const raw={...value,exitCode},row={...diagnosticAttempt(raw,url,new Date().toISOString()),pathObservation:{state:verified?'verified':'unavailable',scope:'isolated-dpi-relay'}};
  return {raw,row};
 }finally{await helper({action:'diagnostic-strategy',op:'stop',lease},{timeout:5000}).catch(()=>{});}
}
const fingerprint=(store,id)=>createHash('sha256').update(JSON.stringify(store.profileSnapshot(id))).digest('hex');
export async function probeSetupGateway(store,supervisor,{gatewayId,domains,strategy},{signal,strategyRequest=requestSetupStrategy}={}){
 const profile=resolveSetupGateway(store.profiles(),gatewayId);if(!profile)throw Error('Gateway not found.');
 domains=normalizeDiagnosticDomains(domains);
 if(strategy && profile.engine!=='zapret')throw Error('DPI strategies require the DPI bypass gateway.');
 if(strategy)normalizeZapretStrategy(strategy);
 const before=fingerprint(store,profile.id),reports=[],resolutions=new Map();let release;
 const resolveOnce=(input,options)=>{const key=input.name+'|'+input.provider;if(!resolutions.has(key))resolutions.set(key,probeEndpointDns(input,options));return resolutions.get(key);};
 try{
  if(!strategy){
   if(!supervisor?.diagnoseGateway)throw Error('Diagnostics are unavailable.');
   release=await diagnosticGatewaySession(store,supervisor,profile.id,{signal});
   for(const engine of ['tor','lantern','geph']){const wrapped=gatewayInChain(store.profiles(),profile.id,engine);if(!wrapped)continue;const transport=await (engine==='tor'?waitForTor:waitForLantern)(supervisor[engine]?.entries.get(wrapped.id),{signal});if(transport.outcome!=='ok')throw Error('The gateway transport is unavailable.');}
  }
  for(const domain of domains){
   signal?.throwIfAborted();let report;
   if(strategy){
    const attempts=[];for(let repeat=0;repeat<2;repeat++)attempts.push(await followDiagnosticRedirects(diagnosticDomainUrl(domain),(url)=>strategyRequest(url,{strategy,signal,resolve:resolveOnce}),{signal}));
    report={attempts,path:{chain:[{id:profile.id,engine:profile.engine}],engineVerified:attempts.every(row=>row.pathObservation?.state==='verified')}};
   }else report=await supervisor.diagnoseGateway(profile.id,{signal,targets:[diagnosticDomainUrl(domain),diagnosticDomainUrl(domain)]});
   const changed=before!==fingerprint(store,profile.id);
   reports.push({domain,attempts:report.attempts,path:{...report.path,configChanged:changed,chain:report.path?.chain?.map((row,index)=>index===0?{...row,id:gatewayId}:row)}});
  }
  return {progress:{state:'completed'},...(strategy?{strategy}:{}),path:{configChanged:before!==fingerprint(store,profile.id)},targetReports:reports};
 }finally{await release?.();}
}

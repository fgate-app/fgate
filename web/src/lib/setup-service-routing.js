import {abortableOperation,defaultOperationTimeoutMs,operationTimeout} from './abortable-operation.js';
import {isSetupVpnGateway} from './setup-gateways.js';
import {ZAPRET_PRESETS} from '../../../shared/zapret.js';
import {normalizeRouteEntry,routeEntrySelection} from '../../../shared/route-preset-entries.js';
import {normalizeDiagnosticDomains} from '../../../shared/diagnostic-targets.js';
export const setupServiceLimits=Object.freeze({attemptMs:defaultOperationTimeoutMs,budgetMs:180000,failureCacheMs:5000,retryMs:10000});
export const setupProbeNow=()=>globalThis.performance?.now() ?? Date.now();
export function serviceCandidates(service,gateways){
 const seen=new Set(),available=gateways.filter(row=>row && typeof row.id==='string' && typeof row.engine==='string' && row.engine!=='direct' && row.enabled!==false && (!row.status || row.status==='available') && !seen.has(row.id) && seen.add(row.id));
 const rank=row=>isSetupVpnGateway(row)?0:row.engine==='geph'?1:service.video?{zapret:2,tor:3,lantern:4}[row.engine]:{lantern:2,tor:3,zapret:4}[row.engine];
 return available.map((row,index)=>({row,index})).sort((a,b)=>rank(a.row)-rank(b.row)||a.index-b.index).flatMap(({row})=>row.engine==='zapret'?ZAPRET_PRESETS.map(strategy=>({gateway:row,strategy:strategy.id})):[{gateway:row,strategy:null}]);
}
export async function selectServiceGateway(service,gateways,{probe,signal,onProgress=()=>{},attemptTimeoutMs=setupServiceLimits.attemptMs,budgetMs=setupServiceLimits.budgetMs,now=setupProbeNow,preferredGatewayId}){
 signal?.throwIfAborted();const budget=Number.isFinite(budgetMs) && budgetMs>=0?budgetMs:setupServiceLimits.budgetMs;const deadline=now()+budget,candidates=serviceCandidates(service,gateways).sort((a,b)=>Number(b.gateway.id===preferredGatewayId)-Number(a.gateway.id===preferredGatewayId)),attempts=[];
 for(const [index,candidate] of candidates.entries()){
  signal?.throwIfAborted();if(now()>=deadline)break;onProgress({index,total:candidates.length,...candidate});
  let result;try{result=await abortableOperation(childSignal=>probe({service,...candidate,signal:childSignal}),{signal,timeoutMs:Math.min(operationTimeout(attemptTimeoutMs),Math.max(1,deadline-now()))});}catch(error){if(signal?.aborted)throw error;result={ok:false};}
  signal?.throwIfAborted();attempts.push({gatewayId:candidate.gateway.id,strategy:candidate.strategy,ok:result?.ok===true});
  if(result?.ok===true)return {gatewayId:candidate.gateway.id,strategy:candidate.strategy,fallback:false,attempts};
 }
 return {gatewayId:'builtin-direct',strategy:null,fallback:true,attempts};
}
// Sample concrete names from the effective rule, respecting exclusions. A successful
// sample is not proof of every domain, video stream or messaging protocol.
export function serviceTestDomains(entries,preferred=[]){
 if(!Array.isArray(entries))return [];if(!Array.isArray(preferred))preferred=[];
 const {entries:effective,exclusions}=routeEntrySelection(entries);
 const covers=(entry,name)=>entry.startsWith('full:')?entry.slice(5)===name:name===entry.replace(/^\*\./,'') || name.endsWith('.'+entry.replace(/^\*\./,''));
 const allowed=name=>!exclusions.some(entry=>covers(entry,name));
 const anchors=preferred.filter(name=>typeof name==='string' && allowed(name) && effective.some(entry=>covers(entry,name)));
 const validAnchors=[];for(const name of anchors){try{validAnchors.push(...normalizeDiagnosticDomains([name]));}catch{}}
 if(validAnchors.length)return [...new Set(validAnchors)].slice(0,3);
 const domains=[];
 for(const raw of effective){const entry=normalizeRouteEntry(raw);if(entry.startsWith('exclude:')||entry.startsWith('keyword:')||entry.startsWith('regexp:'))continue;const name=entry.replace(/^full:/,'').replace(/^\*\./,'');try{const [domain]=normalizeDiagnosticDomains([name]);if(allowed(domain) && !domains.includes(domain))domains.push(domain);}catch{}if(domains.length===3)break;}
 return domains;
}
export function createSetupServiceProbe(api,{probeStrategy,now=setupProbeNow,failureCacheMs=setupServiceLimits.failureCacheMs}={}){
 const lists=new Map();
 return async({service,gateway,strategy,signal})=>{
  signal?.throwIfAborted();let cached=lists.get(service.id),domains=cached && (cached.expires===null || cached.expires>now())?cached.domains:null;
  if(!domains){try{const rule=await api('domain-lists/'+encodeURIComponent(service.id),{signal});domains=serviceTestDomains(rule.domains || [],service.domains || []);}catch(error){if(signal?.aborted)throw error;domains=[];}lists.set(service.id,{domains,expires:domains.length?null:now()+failureCacheMs});}
  if(!domains.length)return {ok:false,reason:'rule-domains-unavailable'};
  if(strategy && !probeStrategy)return {ok:false,reason:'isolated-strategy-probe-unavailable'};
  const report=strategy?await probeStrategy({service,gateway,strategy,domains:[...domains],signal}):await api('profiles/'+encodeURIComponent(gateway.id)+'/diagnostics',{method:'POST',body:JSON.stringify({domains,dns:false,endpoint:false}),signal});
  return {ok:(!strategy || report?.strategy===strategy) && successfulServiceReport(report,domains,gateway.id),domains};
 };
}

export function reusableServiceResult(result,{signature,route,gateways,now=setupProbeNow}){
 if(!result || result.gatewayId!==route || result.fallback && result.retryAfter && now()>=result.retryAfter)return false;
 if(route!=='builtin-direct' && !gateways.some(row=>row.id===route))return false;
 return result.signature===signature || result.manual===true && (route==='builtin-direct' || result.gatewayRevision===(gateways.find(row=>row.id===route)?.revision ?? null));
}

export function successfulServiceReport(report,domains,gatewayId){
 if(report?.progress?.state!=='completed' || report.path?.configChanged || !domains.length)return false;
 const targets=Array.isArray(report.targetReports)?report.targetReports:[];
 return domains.every(domain=>{
  const matches=targets.filter(row=>row?.domain===domain);if(matches.length!==1)return false;
  const target=matches[0],path=target.path;
  return path?.engineVerified===true && !path.configChanged && path.chain?.[0]?.id===gatewayId && Array.isArray(target.attempts) && target.attempts.length>0 && target.attempts.every(attempt=>attempt?.outcome==='ok' && attempt.complete!==false);
 });
}

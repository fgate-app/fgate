import {ZAPRET_PRESETS} from '../../../shared/zapret.js';
import {createSetupServiceProbe,successfulServiceReport} from './setup-service-routing.js';
const wait=(ms,signal)=>new Promise((resolve,reject)=>{if(signal?.aborted)return reject(signal.reason);const done=()=>{signal?.removeEventListener('abort',abort);resolve();},timer=setTimeout(done,ms),abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason);};signal?.addEventListener('abort',abort,{once:true});});
export function createSetupApiAdapter(api,{onContext=()=>{}}={}){
 let catalogTask=null,failedUntil=0;
 async function catalog(signal){
  if(Date.now()<failedUntil)return;
  if(!catalogTask)catalogTask=(async()=>{let status=await api('domain-lists',{signal});if(status.preparation?.state==='missing')await api('domain-lists/update',{method:'POST',body:'{}',signal});for(let i=0;i<120;i++){status=await api('domain-lists',{signal});if(status.preparation?.state==='ready')return;if(status.preparation?.state==='error')throw Error('The domain catalog could not be prepared.');await wait(500,signal);}throw Error('The domain catalog could not be prepared.');})().catch(error=>{failedUntil=Date.now()+10000;throw error;}).finally(()=>{catalogTask=null;});
  return catalogTask;
 }
 const serviceApi=async(path,options={})=>{
  if(path.startsWith('domain-lists/'))await catalog(options.signal);
  const match=/^profiles\/([\w-]+)\/diagnostics$/.exec(path);if(match)return api('setup/probe',{...options,body:JSON.stringify({...JSON.parse(options.body),gatewayId:match[1]})});
  return api(path,options);
 };
 const probeService=createSetupServiceProbe(serviceApi,{probeStrategy:({gateway,strategy,domains,signal})=>api('setup/probe',{method:'POST',body:JSON.stringify({gatewayId:gateway.id,strategy,domains}),signal})});
 return {
  probeTimeoutMs:300000,serviceTimeoutMs:90000,serviceBudgetMs:420000,
  async list({signal}={}){let context;for(let i=0;i<90;i++){context=await api('setup/context',{signal});if(context.runtimeReady&&!['applying','awaiting-confirmation','rolling-back'].includes(context.operation?.state))break;await wait(1000,signal);}onContext(context);return context.profiles;},
  async probe(gateway,{signal,onProgress=()=>{}}={}){const domains=['www.gstatic.com'];for(const strategy of gateway.engine==='zapret'?ZAPRET_PRESETS.map(row=>row.id):[null]){signal?.throwIfAborted();onProgress({strategy});const report=await api('setup/probe',{method:'POST',body:JSON.stringify({gatewayId:gateway.id,domains,...(strategy?{strategy}:{})}),signal});if(successfulServiceReport(report,domains,gateway.id))return {ok:true};}return {ok:false};},
  probeService,
  async add(payload){const result=await api('profiles/import',{method:'POST',body:JSON.stringify(payload)});return {gatewayIds:(result.profiles || [result]).map(row=>row.id)};},
  subscriptionApi:(...args)=>api(...args),
 };
}

import {setupServiceIconSource} from './setup-service-icons.js';
import {setupConnectionDefaults} from '../lib/setup-connections.js';
import {configRecords,configKind} from '../../../shared/gateway-config.js';
import {profileLinkName} from '../../../shared/profile-name.js';
function delay(ms,signal){return new Promise((resolve,reject)=>{
 if(signal?.aborted){reject(new DOMException('Aborted','AbortError'));return;}
 const finish=()=>{signal?.removeEventListener('abort',abort);resolve();},timer=setTimeout(finish,ms);
 function abort(){clearTimeout(timer);signal.removeEventListener('abort',abort);reject(new DOMException('Aborted','AbortError'));}signal?.addEventListener('abort',abort,{once:true});
});}
// Story-owned adapter: form contracts are real, resource fetching and probes are isolated.
export function createSetupConnectionsFixture({scenario=()=> 'success',probeMs=700}={}){
 const rows=setupConnectionDefaults.map(row=>({...row})),previews=new Map();let nextId=0,listFailed=false,serviceDelayed=false;
 return {
  iconSource:setupServiceIconSource,
  serviceTimeoutMs:scenario()==='stalled-service'?200:undefined,
  async probeService({service,gateway,strategy,signal}){
   if(!serviceDelayed && scenario()==='stalled-service'){serviceDelayed=true;await new Promise(()=>{});}
   if(!serviceDelayed && scenario()==='late-service'){serviceDelayed=true;await delay(500);return {ok:true};}
   await delay(probeMs,signal);
   const state=scenario();
   return {ok:!['offline','dns-error','services-unavailable'].includes(state) && !(state==='video-strategies' && service.video && strategy!=='youtube') && !(gateway.engine==='zapret' && (state==='dpi-failed' || strategy!==(service.video?'youtube':'nfqws2'))) && !(state==='gateway-error' && !['direct','zapret'].includes(gateway.engine))};
  },
  list:async()=>{if(scenario()==='list-error-once' && !listFailed){listFailed=true;throw Error('Catalog unavailable.');}return rows.map(row=>({...row}));},
  async probe(row,{signal,onProgress=()=>{}}={}){if(row.engine==='zapret')onProgress({strategy:'md5sum'});await delay(probeMs,signal);return {ok:!(scenario()==='subscription-unavailable' && row.id.startsWith('setup-sub-')) &&scenario()!=='offline' && !(row.engine==='zapret' && scenario()==='dpi-failed') && !(row.engine==='lantern') && !(scenario()==='gateway-error' && !['direct','zapret'].includes(row.engine))};},
  async add(payload){const records=configRecords(payload.value),gatewayIds=[];for(const config of records){const name=payload.name || profileLinkName(config) || configKind(config),id='setup-import-'+(++nextId);rows.push({id,name,engine:configKind(config)});gatewayIds.push(id);}return {gatewayIds};},
  async subscriptionApi(path,options={}){
   if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');
   const body=JSON.parse(options.body || '{}');
   if(path==='gateway-subscriptions/preview'){
    const url=new URL(body.url);if(!['http:','https:'].includes(url.protocol))throw Error('Invalid subscription URL.');
    await delay(300,options.signal);const token=String(++nextId),records=(scenario()==='empty-subscription'?[]:['Europe','USA','Asia']).map((region,i)=>({key:token+'-'+i,label:(body.name || 'VPN')+' · '+region,type:'VLESS',enabled:true,available:true}));
    previews.set(token,records);return {token,records,selected:records.map(row=>row.key)};
   }
   if(path==='gateway-subscriptions'){
    const records=previews.get(body.token);if(!records)throw Error('Load connections before saving.');
    const gatewayIds=[];for(const row of records.filter(row=>body.selected.includes(row.key))){const id='setup-sub-'+row.key;rows.push({id,name:row.label,engine:row.type});gatewayIds.push(id);}previews.delete(body.token);return {ok:true,gatewayIds};
   }
   throw Error('Unsupported setup story request.');
  },
 };
}

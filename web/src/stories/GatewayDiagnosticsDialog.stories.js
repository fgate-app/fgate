import {ref,nextTick} from 'vue';
import GatewayDiagnosticsDialog from '../components/GatewayDiagnosticsDialog.vue';
import AppButton from '../components/AppButton.vue';
import {allChecksReport,providers} from './diagnostic-fixtures.js';

// Synthetic reports only. The component uses its normal API/event lifecycle;
// no real diagnostics or settings writes are made by this playground.
const proxy={id:'demo-proxy',name:'Demo gateway',engine:'xray',protocol:'vless'};
const domains=['example.com','example.org'];
const identity={ip:'192.0.2.42',country:'Netherlands',countryCode:'NL',city:'Amsterdam',provider:'Example network',asn:'AS64496'};
const attempt=(domain,ok=true)=>({url:`https://${domain}/`,outcome:ok?'ok':'failed',routeVerified:true,observation:ok?'response':'timeout',stages:[{id:'tls',state:ok?'ok':'failed'},{id:'http',state:ok?'ok':'skipped',...(ok?{status:200}:{})}]});
function reportFor(scenario){
 const attempts=scenario==='unavailable'?[]:domains.map((domain,index)=>attempt(domain,scenario!=='failed' && (scenario!=='partial' || index===0)));
 const state=({'time-limit':'budget-exhausted',interrupted:'interrupted'})[scenario] || 'completed';
 return {gatewayKind:'proxy',domains,egressIdentity:scenario==='failed'?undefined:identity,attempts,
  targetReports:attempts.map(row=>({domain:new URL(row.url).hostname,attempts:[row]})),
  progress:{state,steps:[{id:'websites',kind:'websites',state:'finished',outcome:scenario==='failed'?'failed':scenario==='partial'?'partial':'ok'}]}};
}
function demoApi(scenario){
 return async (path,options={})=>{
  if(path==='diagnostics/dns/providers' && ['all-checks','multiple-domains'].includes(scenario))return {providers,defaults:['demo','secondary']};
  if(path==='diagnostics/dns/providers')return {providers:[{id:'cloudflare',name:'Cloudflare'},{id:'quad9',name:'Quad9'}],defaults:['cloudflare','quad9']};
  if(path.endsWith('/config'))return {tlsRecordSplit:false};
  if(!path.endsWith('/diagnostics'))throw new Error('Unsupported demo request');
  if(['preparing','running','cancelled'].includes(scenario)){
   if(scenario!=='preparing')options.onDiagnosticEvent({type:'progress',report:{attempts:[attempt(domains[0])],domains,egressIdentity:identity},progress:{state:'running',steps:[
    {id:'server',kind:'server',state:'finished',outcome:'ok'},
    {id:'website-1',kind:'websites',domain:domains[0],state:'finished',outcome:'ok'},
    {id:'website-2',kind:'websites',domain:domains[1],state:'running'},
    {id:'protocols',kind:'protocols',state:'pending'},
   ]}});
   return new Promise((resolve,reject)=>{
    const abort=()=>reject(new DOMException('Aborted','AbortError'));
    if(options.signal.aborted)abort();else options.signal.addEventListener('abort',abort,{once:true});
   });
  }
  if(scenario==='all-checks')return structuredClone(allChecksReport);
  if(scenario==='multiple-domains'){const value=structuredClone(allChecksReport);for(const field of ['tlsFingerprints','tlsRecords','mtu','protocols','speedtest','pairedTransfer'])delete value[field];return value;}
  if(scenario==='interrupted')throw new Error('Diagnostics interrupted');
  return reportFor(scenario);
 };
}
export default {
 title:'Components/Gateway diagnostics dialog',component:GatewayDiagnosticsDialog,
 parameters:{layout:'fullscreen'},
 args:{scenario:'settings',profile:proxy},
 argTypes:{scenario:{control:false},api:{control:false},profiles:{control:false}},
 render:args=>({components:{GatewayDiagnosticsDialog,AppButton},setup(){
  const open=ref(true),api=demoApi(args.scenario);
  return {args,open,api};
 },template:'<AppButton @click="open=true">Open diagnostics</AppButton><GatewayDiagnosticsDialog :open="open" :profile="args.profile" :profiles="[args.profile]" :api="api" @close="open=false" />'}),
};
// Drive real controls instead of exposing or assigning private component state.
const start=async ({canvasElement})=>{
 const doc=canvasElement.ownerDocument;
 doc.querySelector('[data-testid="diagnostic-retry"]').click();
 await new Promise(resolve=>requestAnimationFrame(resolve));
};
const state=scenario=>({args:{scenario},play:start});
export const ProxySettings={};
export const DirectSettings={args:{profile:{id:'direct',name:'Direct',engine:'direct'}}};
export const DpiBypassSettings={args:{profile:{id:'dpi',name:'DPI bypass',engine:'zapret'}}};
export const Preparing=state('preparing');
export const Running=state('running');
export const Success=state('success');
export const PartialFailure=state('partial');
export const Failed=state('failed');
export const Unavailable=state('unavailable');
export const TimeLimit=state('time-limit');
export const Interrupted=state('interrupted');
export const Cancelled={args:{scenario:'cancelled'},play:async context=>{
 await start(context);
 context.canvasElement.ownerDocument.querySelector('[data-testid="diagnostic-cancel"]').click();
}};

export const MultipleDomains={...state('multiple-domains'),name:'Multiple domains in one dialog'};
export const AllChecksEnabled={args:{scenario:'all-checks'},name:'All checks enabled',play:async context=>{
 // Use the actual settings so Retry also shows the enabled options.
 await nextTick();
 for(let pass=0;pass<2;pass++){
  for(const input of context.canvasElement.ownerDocument.querySelectorAll('[data-testid="diagnostic-settings"] input[role="switch"]'))if(!input.checked && !input.disabled)input.click();
  await nextTick();
 }
 await start(context);
}};

import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isIP} from 'node:net';
import {deviceTrackingId} from '../shared/device-tracking.js';
import {routeAssessment} from '../shared/route-health.js';
import {transitContains} from '../shared/network-transit.js';
import {resolveGatewayGroups} from './gateway-groups.js';
const execute=promisify(execFile),INTERVAL=30000,COOLDOWN=300000;

// One bounded ICMP observation, only for explicitly selected devices. A failure
// establishes absence only after this device has answered before and three rounds agree.
export async function probeDevice(ip,{run=execute,platform=process.platform,signal}={}){
 if(platform!=='linux' || isIP(ip)!==4 || /^(0\.|127\.|169\.254\.|198\.(18|19)\.)/.test(ip) || Number(ip.split('.')[0])>=224)return null;
 try{await run('ping',['-n','-c','1','-W','1','--',ip],{timeout:1500,maxBuffer:4096,signal});return true;}
 catch(error){return error.code===1 && !error.killed?false:null;}
}
const name=value=>String(value || '').replace(/[\x00-\x1f\x7f]/g,'').slice(0,100);
export class DeviceStateMonitor{
 constructor({now=Date.now,probe=probeDevice}={}){this.now=now;this.probe=probe;this.entries=new Map();this.lastAt=-Infinity;this.closed=false;}
 stop(){this.closed=true;this.controller?.abort();this.entries.clear();}
 reset(){this.controller?.abort();this.entries.clear();this.lastAt=-Infinity;}
 transition(key,value){
  if(value==null){this.entries.delete(key);return false;}
  const at=this.now(),old=this.entries.get(key);
  if(!old){this.entries.set(key,{value,pending:value,count:0,lastAt:-Infinity});return false;}
  if(value===old.value){old.pending=value;old.count=0;return false;}
  old.count=old.pending===value?old.count+1:1;old.pending=value;
  if(old.count<3 || at-old.lastAt<COOLDOWN)return false;
  old.value=value;old.count=0;old.lastAt=at;return true;
 }
 async tick(notifier,{store,supervisor,setup,clients}){
  if(this.closed || this.pending)return;
  if(this.generation!==notifier.generation){this.reset();this.generation=notifier.generation;}
  const cfg=notifier.status(),tracked=store.deviceTracking();
  const enabled=new Set(tracked.map(row=>row.id));notifier.pruneDeviceEvents(enabled);
  if(!cfg.enabled || !cfg.categories.includes('devices') || !tracked.length){this.reset();return;}
  if(this.now()-this.lastAt<INTERVAL)return;
  this.lastAt=this.now();const generation=notifier.generation;
  const current=()=>!this.closed && !this.controller.signal.aborted && generation===notifier.generation;
  this.controller=new AbortController();
  const task=(async()=>{
   const rows=await clients();if(!current())return;
   const byId=new Map(rows.filter(row=>!row.remote).map(row=>[deviceTrackingId(row),row]));
   const selected=tracked.map(row=>byId.get(row.id)).filter(row=>row && isIP(row.ip)===4 && (!row.transit || transitContains(setup(),row.ip)));
   const keys=new Set(selected.map(deviceTrackingId));
   for(const key of this.entries.keys())if(![...keys].some(id=>key===id+':presence' || key.startsWith(id+':route:') || key===id+':echo' || key===id+':ip'))this.entries.delete(key);
   const outcomes=new Map(),pending=[...new Set(selected.filter(row=>row.online!==true).map(row=>row.ip))];
   // Coalesce duplicate addresses and bound concurrent processes across all devices.
   await Promise.all(Array.from({length:Math.min(4,pending.length)},async()=>{while(pending.length && current()){const ip=pending.shift();let value;try{value=await this.probe(ip,{signal:this.controller.signal});}catch{value=null;}outcomes.set(ip,value);}}));
   if(!current())return;
   const profiles=store.profiles().map(p=>supervisor?.autoEnabledIds?.has(p.id)?{...p,enabled:true}:p),groups=resolveGatewayGroups(store,supervisor),routes=store.deviceRoutes().filter(r=>r.enabled!==false);
   let telemetry;try{telemetry=await supervisor?.telemetry?.(profiles,groups,{includeUdp:false});}catch{}if(!current())return;
   const changes=new Map(),states=new Map();
   const change=(kind,row,routeId='',routeName='')=>{const key=routeId?'device-gateway:'+routeId:'device-presence:'+deviceTrackingId(row),event=changes.get(key+':'+kind) || {kind,key,devices:[],routeName};event.devices.push({id:deviceTrackingId(row),name:name(row.hostname || row.name),ip:row.ip});changes.set(key+':'+kind,event);};
   for(const row of selected){
    const id=deviceTrackingId(row),echo=outcomes.get(row.ip);
    if(this.entries.get(id+':ip')?.value!==row.ip){for(const key of this.entries.keys())if(key.startsWith(id+':'))this.entries.delete(key);this.entries.set(id+':ip',{value:row.ip});}
    if(echo===true)this.entries.set(id+':echo',{value:true});
    // An inactive engine connection and an old DHCP lease are not negative evidence.
    const presence=row.online===true || echo===true?true:row.online===false && !row.transit?false:echo===false && this.entries.has(id+':echo')?false:null;
    states.set(id,{presence});
    if(this.transition(id+':presence',presence))change(presence?'deviceOnline':'deviceOffline',row);
    const route=routes.find(rule=>rule.identifier===row.ip || String(rule.identifier).toLowerCase()===row.mac?.toLowerCase());
    const routeId=route?.routeId || route?.route_id;
    for(const key of this.entries.keys())if(key.startsWith(id+':route:') && key!==id+':route:'+routeId)this.entries.delete(key);
    if(!routeId)continue; // Domain-dependent routes do not define a device-wide exit.
    const assessment=routeAssessment(routeId,profiles,groups,telemetry),state=assessment.state==null || assessment.state==='unknown'?null:assessment.state==='ok'?'ready':['gatewayDisabled','groupDisabled'].includes(assessment.reason)?'disabled':assessment.reason==='missing'?'missing':'failed';
    Object.assign(states.get(id),{gateway:state,routeId});
    const target=profiles.find(p=>p.id===routeId) || groups.find(g=>g.id===routeId);
    if(this.transition(id+':route:'+routeId,state))change(state==='ready'?'deviceGatewayRestored':state==='disabled'?'deviceGatewayDisabled':state==='missing'?'deviceGatewayMissing':'deviceGatewayFailed',row,routeId,name(target?.name || route?.name));
   }
   const expected={deviceOnline:['presence',true],deviceOffline:['presence',false],deviceGatewayRestored:['gateway','ready'],deviceGatewayFailed:['gateway','failed'],deviceGatewayDisabled:['gateway','disabled'],deviceGatewayMissing:['gateway','missing']};
   notifier.pruneDeviceEvents(new Set(store.deviceTracking().map(row=>row.id)),(event,device)=>{const [key,value]=expected[event.kind] || [];return states.get(device.id)?.[key]===value && (key!=='gateway' || event.key==='device-gateway:'+states.get(device.id)?.routeId);});
   const stillEnabled=new Set(store.deviceTracking().map(row=>row.id));
   for(const event of changes.values()){event.devices=event.devices.filter(device=>stillEnabled.has(device.id));if(event.devices.length)notifier.enqueue('devices',event.kind,'Device',event.key,{devices:event.devices,routeName:event.routeName});}
  })();
  this.pending=task;try{await task;}finally{if(this.pending===task)this.pending=null;}
 }
}

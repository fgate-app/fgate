import {networkInterfaces} from 'node:os';
import {isIP} from 'node:net';
import {clientNetworks,logicalInterface} from '../shared/network.js';
import {adguardDomainRule} from './route-entries.js';

export const SYSTEM_LOCAL_NAME='fgate.home';
export const SYSTEM_LOCAL_ID='system-fgate-home';
export const SYSTEM_LOCAL_ERROR='This local name is managed by the system.';
export const isSystemLocalRoute=route=>route?.id===SYSTEM_LOCAL_ID || route?.alias?.toLowerCase()===SYSTEM_LOCAL_NAME;

// Read assigned addresses, never a saved subnet or a VPN/TUN address. No DNS
// queries, subprocesses or background polling are needed to build this record.
export function localDnsRoutes(routes,setup={},interfaces=networkInterfaces(),{enabled=true}={}){
 const addresses=name=>(Object.hasOwn(interfaces,name) && Array.isArray(interfaces[name])?interfaces[name]:[]).filter(row=>!row.internal && isIP(row.address)===4 && !/^(?:0\.|127\.|169\.254\.|198\.(?:18|19)\.)/.test(row.address) && Number(row.address.split('.')[0])<224).map(row=>row.address);
 const own=clientNetworks(setup).filter(row=>row.interface);
 const candidates=[
  ...(setup.transit?.enabled?addresses(setup.transit.interface):[]),
  ...own.flatMap(row=>addresses(logicalInterface(row.interface,row.vlanId)).filter(address=>address===row.subnet?.split('/')[0])),
  ...addresses(setup.uplink?.interface),
 ];
 const target=candidates[0] || '';
 return [{id:SYSTEM_LOCAL_ID,alias:SYSTEM_LOCAL_NAME,target,enabled,system:true},...routes.filter(route=>!isSystemLocalRoute(route))];
}

// AdGuard resolves a CNAME through its upstream, not through another rewrite.
// Flatten links between our own aliases so they cannot turn into fake-IP.
export function localDnsRules(routes){
 const byName=new Map(routes.map(row=>[row.alias,row])),resolved=new Map();
 function targetFor(name){
  const path=[],seen=new Set();let target=name;
  while(byName.has(target) && !resolved.has(target)){
   if(seen.has(target)){target='';break;}
   seen.add(target);path.push(target);const row=byName.get(target);
   target=row.enabled!==false && !row.target.includes('/')?row.target:'';
  }
  if(resolved.has(target))target=resolved.get(target);
  for(const alias of path)resolved.set(alias,target);
  return target;
 }
 return routes.filter(row=>row.system || row.enabled!==false && !row.target.includes('/')).map(row=>{
  const target=targetFor(row.alias),type=isIP(target)===4?'A':isIP(target)===6?'AAAA':'CNAME';
  return `${adguardDomainRule('full:'+row.alias)}$dnsrewrite=NOERROR;${target?type:''};${target}`;
 });
}

import {transitContains} from '../shared/network-transit.js';
// Reuse the engine's existing traffic sample. Routed clients have an IP, but
// the Ethernet neighbour is their router: never report that MAC as theirs.
export function createTransitClients({now=Date.now}={}){
 const remembered=new Map();
 return (setup,local,observations,names=[],monitored=[])=>{
  if(!setup.transit?.enabled){remembered.clear();return local;}
  const active=new Map();
  if(observations?.available)for(const path of observations.paths || []){
   if(!transitContains(setup,path.sourceIP) || path.inboundUser)continue;
   const value=active.get(path.sourceIP) || {upload:0,download:0};value.upload+=path.upload || 0;value.download+=path.download || 0;active.set(path.sourceIP,value);
  }
  for(const ip of active.keys())remembered.set(ip,now());
  for(const [ip,time] of remembered)if(now()-time>300000 || !transitContains(setup,ip))remembered.delete(ip);
  const known=new Set(local.map(client=>client.ip));
  const aliases=new Map(names.map(row=>[row.ip,row.hostname]));
  const visible=new Set(remembered.keys());
  for(const ip of [...aliases.keys(),...monitored])if(!visible.has(ip) && !known.has(ip) && transitContains(setup,ip))visible.add(ip);
  return [...local,...[...visible].filter(ip=>!known.has(ip)).map(ip=>({ip,mac:'',hostname:aliases.get(ip) || '',clientId:'',staticIp:null,expiresAt:null,transit:true,online:observations?.available?active.has(ip):null,traffic:active.get(ip) || null}))];
 };
}

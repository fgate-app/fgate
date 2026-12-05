import {customGroupHealth} from '../shared/group-health.js';
import {gatewayFingerprint} from './gateway-location.js';
import {gatewayHealthInterval,gatewayHealthTimeout,gatewayHealthUrls} from './gateway-health-policy.js';

// Standalone configurations keep autonomous group checks. Managed configurations
// share actual proxy objects through one native provider per gateway instead.
export function configureSharedHealth(config,{profiles,configs=[],url=gatewayHealthUrls[0],interval=gatewayHealthInterval/1000,timeoutForProfile=()=>gatewayHealthTimeout,groupChecks={}}={}){
 config.profile={...config.profile,'store-selected':false};
 const groups=config['proxy-groups'] ||= [],providers=config['proxy-providers'] ||= {},byTag=new Map(),entries=[],plans=[];
 const proxies=new Map((config.proxies || []).map(p=>[p.name,p])),moved=new Set();
 for(const profile of profiles){
  if(profile.enabled===false)continue;
  const base=`p-${profile.id.slice(0,8)}`,tag=profile.engine==='direct'?'DIRECT':base+'-grp';
  const proxy=profile.engine==='direct'?{type:'direct'}:proxies.get(base);
  if(!proxy)continue;
  const provider='fg-health-'+profile.id,timeout=timeoutForProfile(profile) || gatewayHealthTimeout;
  providers[provider]={type:'inline',payload:[{...proxy,name:tag}],'health-check':{enable:true,url,interval,timeout,lazy:false}};
  byTag.set(tag,provider);entries.push({id:profile.id,tag,provider,url,local:['direct','zapret'].includes(profile.engine),interval:interval*1000,timeout,key:gatewayFingerprint(profiles,configs,profile.id)});
  if(profile.engine==='direct')continue;
  moved.add(base);
  const wrapper=groups.find(g=>g.name===tag);
  if(wrapper){delete wrapper.proxies;wrapper.use=[provider];wrapper['empty-fallback']='REJECT';}
  // Wrapping and engine diagnostics still address p-ID. Both aliases refer to
  // the exact provider object, including stateful UDP/QUIC/WireGuard adapters.
  groups.push({name:base,type:'select',use:[provider],'empty-fallback':'REJECT'});
 }
 config.proxies=(config.proxies || []).filter(p=>!moved.has(p.name));if(!config.proxies.length)delete config.proxies;
 const nativePools=[];
 for(const group of [...groups]){
  const scope=groupChecks[group.name],check=scope && customGroupHealth(scope)?scope:null;
  const poolUrl=url;
  if(group.type==='select' && check){
   const name=group.name,members=group.proxies || [];group.proxies=['REJECT',...members.filter(member=>member!=='REJECT')];
   plans.push({name,kind:'manual',choices:members,check});continue;
  }
  if(check && ['url-test','fallback'].includes(group.type)){
   const name=group.name,type=group.type,members=group.proxies || [],tolerance=group.tolerance || 0;
   Object.keys(group).forEach(key=>{if(key!=='name')delete group[key];});group.type='select';group.proxies=['REJECT',...members.filter(member=>member!=='REJECT')];
   plans.push({name,kind:type==='fallback'?'fallback':'fastest',choices:members,tolerance,check});continue;
  }
  if(group.type==='load-balance'){
   const name=group.name,members=group.proxies || [],pool='fg-pool-'+name;
   group.name=pool;group.interval=0;group.url=poolUrl;
   group.use=members.filter(tag=>byTag.has(tag)).map(tag=>byTag.get(tag));group.proxies=members.filter(tag=>!byTag.has(tag));
   if(!group.use?.length)delete group.use;if(!group.proxies?.length)delete group.proxies;
   group['empty-fallback']='REJECT';groups.push({name,type:'select',proxies:['REJECT',pool,...members]});
   plans.push({name,kind:'balance',pool,choices:members,...(check?{check}:{} )});continue;
  }
  if(!['url-test','fallback'].includes(group.type))continue;
  const members=group.proxies || [],allLeaves=members.length && members.every(tag=>byTag.has(tag));
  if(members.length===1 && members[0]==='REJECT'){
   Object.keys(group).forEach(key=>{if(!['name','type','proxies'].includes(key))delete group[key];});group.type='select';continue;
  }
  const name=group.name,type=group.type,tolerance=group.tolerance || 0;
  if(allLeaves){
   const pool='fg-pool-'+name;group.name=pool;delete group.proxies;group.use=members.map(tag=>byTag.get(tag));group['empty-fallback']='REJECT';group.url=url;group.interval=0;
   nativePools.push({name,kind:'native',pool,nativeType:type,choices:[pool,...members],tolerance});
   groups.push({name,type:'select',proxies:['REJECT',pool,...members]});
  }else{
   const choices=[...members];
   if(type==='url-test'){
    const leaves=members.filter(tag=>byTag.has(tag));
    if(leaves.length){
     const pool='fg-pool-'+name;
     groups.push({name:pool,type:'url-test',use:leaves.map(tag=>byTag.get(tag)),url,interval:0,tolerance,'empty-fallback':'REJECT'});
     choices.splice(0,choices.length,pool,...members.filter(tag=>!byTag.has(tag)));
    }
   }
   Object.keys(group).forEach(key=>{if(key!=='name')delete group[key];});group.type='select';group.proxies=['REJECT',...choices];
   plans.push({name,kind:type==='fallback'?'fallback':'fastest',choices,tolerance});
  }
 }
 return {config,plan:{entries,groups:[...nativePools,...plans]}};
}

import {transitFirewallSignature,missingRouteTable,routeMatches} from './transit-integrity.js';
import {replaceConfigurationFile} from './configuration-files.js';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {TRANSIT_TUN,TRANSIT_TABLE,TRANSIT_MARK,RETURN_MARK,TRANSIT_ROUTE_TABLE,RETURN_ROUTE_TABLE,TRANSIT_ROUTE_PRIORITY,RETURN_ROUTE_PRIORITY,normalizeTransit,TRANSIT_LOCAL_DESTINATIONS,TRANSIT_EXCLUDED_SOURCES,ipv4Network,transitContains} from '../shared/network-transit.js';

// Only packets from the trusted transit ingress enter the TUN.
// Host sockets, local administration and LAN destinations retain their routes.
// Local learning is limited to inbound TCP handshakes and DNS requests: replies
// from upstream UDP sockets must never turn Internet servers into LAN clients.
export function transitNft(config,{clients=[]}={}){
 const iface=JSON.stringify(config.interface),manual=normalizeTransit(config).mode==='manual',sources=manual?`ip saddr { ${config.subnets.join(', ')} } `:'meta nfproto ipv4 ',excluded=`{ ${(config.excludedSources || TRANSIT_EXCLUDED_SOURCES).join(', ')} }`;
 return `table inet ${TRANSIT_TABLE} {
 set clients {
  type ipv4_addr; flags dynamic,timeout; timeout 1d; size 65536;
  ${clients.length?'elements = { '+clients.join(', ')+' }':''}
 }
 chain classify {
  type filter hook prerouting priority mangle; policy accept;
  iifname "${TRANSIT_TUN}" ip daddr @clients update @clients { ip daddr timeout 1d } meta mark set ${RETURN_MARK} return
  iifname ${iface} ip saddr ${excluded} drop
  iifname ${iface} fib saddr type local drop
  iifname ${iface} ${sources}fib daddr type local tcp flags & (syn | ack) == syn update @clients { ip saddr timeout 1d } return
  iifname ${iface} ${sources}fib daddr type local udp dport 53 update @clients { ip saddr timeout 1d } return
  iifname ${iface} ${sources}fib daddr type local return
  iifname ${iface} ${sources}ip daddr { ${TRANSIT_LOCAL_DESTINATIONS.map(value=>value.replace(/\/32$/,'')).join(', ')} } return
  iifname ${iface} ${sources}update @clients { ip saddr timeout 1d }
  iifname ${iface} ${sources}meta mark set ${TRANSIT_MARK}
 }
 chain local_reply {
  type route hook output priority mangle; policy accept;
  ${config.onLinkSubnets?.length?'ip daddr { '+config.onLinkSubnets.join(', ')+' } return':''}
  ip daddr @clients update @clients { ip daddr timeout 1d } meta mark set ${RETURN_MARK}
 }
 chain dns {
  type nat hook prerouting priority dstnat; policy accept;
  iifname ${iface} ip saddr ${excluded} drop
  iifname ${iface} fib saddr type local drop
  iifname ${iface} ${sources}udp dport 53 redirect to :53053
  iifname ${iface} ${sources}tcp dport 53 redirect to :53053
 }
 chain guard {
  type filter hook forward priority -10; policy accept;
  iifname ${iface} meta nfproto ipv6 counter drop
  meta mark ${TRANSIT_MARK} ${config.suspended?'':`oifname != "${TRANSIT_TUN}" `}counter drop
 }
}
`;
}
const routePairs=[[TRANSIT_MARK,TRANSIT_ROUTE_TABLE,TRANSIT_ROUTE_PRIORITY],[RETURN_MARK,RETURN_ROUTE_TABLE,RETURN_ROUTE_PRIORITY]];
export class TransitNetwork {
 constructor({run,stateDir,now=Date.now,integrityInterval=30000}){Object.assign(this,{run,stateDir,now,integrityInterval});this.integrityAt=-Infinity;this.config=normalizeTransit();this.sysctls={};this.file=join(stateDir,'transit-runtime.json');this.queue=Promise.resolve();}
 serial(work){const result=this.queue.then(work);this.queue=result.catch(()=>{});return result;}
 apply(config){return this.serial(async()=>{const previous=this.config;this.config=config;try{await this.install(config);await this.save();}catch(error){try{this.config=previous;await this.install(previous);await this.save();}catch(rollback){throw Error(`${error.message} Transit recovery: ${rollback.message}`);}throw error;}});}
 async save(){replaceConfigurationFile(this.file,JSON.stringify({config:this.config,sysctls:this.sysctls}));}
 async recover(validate){
  let raw;try{raw=await readFile(this.file,'utf8');}catch(error){if(error.code==='ENOENT')return;throw error;}
  const saved=JSON.parse(raw),config=validate(saved.config),originals=saved.sysctls || {};
  if(!originals || typeof originals!=='object' || Array.isArray(originals) || Object.entries(originals).some(([key,value])=>!(/^net[./]ipv4[./]conf[./][a-zA-Z0-9_.:-]{1,15}[./](rp_filter|send_redirects)$/.test(key)) || !/^[012]$/.test(value)))throw Error('Invalid transit runtime state.');
  const exclusions=saved.config.excludedSources;if(exclusions!==undefined && (!Array.isArray(exclusions) || exclusions.length>1024 || exclusions.some(value=>!ipv4Network(value))))throw Error('Invalid transit source exclusions.');
  if(config.onLinkSubnets!==undefined && (!Array.isArray(config.onLinkSubnets) || config.onLinkSubnets.some(value=>!ipv4Network(value))))throw Error('Invalid transit interface networks.');
  const excludedSources=[...new Set([...(config.excludedSources || TRANSIT_EXCLUDED_SOURCES),...(exclusions || [])].map(value=>ipv4Network(value).cidr))];
  if(saved.config.suspended!==undefined && typeof saved.config.suspended!=='boolean')throw Error('Invalid transit suspension state.');
  this.sysctls=originals;await this.apply({...config,excludedSources,suspended:saved.config.suspended===true});
 }
 async firewall(config){
  const exists=await this.run('nft',['list','table','inet',TRANSIT_TABLE]).then(()=>true).catch(()=>false);
  if(!exists && !config.enabled)return;
  // Retain learned /32 return destinations across a policy reapply, without
  // inventing subnet masks or interrupting established UDP streams.
  let clients=[];
  if(exists && config.enabled){
   const saved=await this.run('nft',['-j','list','set','inet',TRANSIT_TABLE,'clients'],{maxBuffer:16<<20}).then(JSON.parse).catch(()=>null);
   const elements=saved?.nftables?.find(row=>row.set?.name==='clients')?.set?.elem || [];
   clients=[...new Set(elements.map(row=>typeof row==='string'?row:row?.elem?.val).filter(address=>typeof address==='string' && transitContains({transit:config},address)))].slice(0,65536);
  }
  const path=join(this.stateDir,'transit.next.nft');
  await writeFile(path,(exists?`delete table inet ${TRANSIT_TABLE}\n`:'')+(config.enabled?transitNft(config,{clients}):''),{mode:0o600});
  await this.run('nft',['--check','-f',path]);await this.run('nft',['-f',path]);
  this.firewallSignature=config.enabled?await this.readFirewallSignature():null;
 }
 async rules(enabled,dryRun=false){
  const rules=JSON.parse(await this.run('ip',['-j','-4','rule','show']));
  for(const [mark,table,priority] of routePairs){
   const present=rules.filter(row=>Number(row.priority)===priority);
   if(present.some(row=>Number(row.fwmark)!==mark || Number(row.table)!==table || (row.fwmask!==undefined && Number(row.fwmask)!==0xffffffff)))throw Error('Transit routing priorities are already in use.');
  }
  if(dryRun)return;
  for(const [mark,table,priority] of routePairs){
   const present=rules.filter(row=>Number(row.priority)===priority);
   if(enabled && !present.length)await this.run('ip',['-4','rule','add','priority',String(priority),'fwmark',`${mark}/0xffffffff`,'lookup',String(table)]);
   if(!enabled && present.length)await this.run('ip',['-4','rule','del','priority',String(priority),'fwmark',`${mark}/0xffffffff`,'lookup',String(table)]);
  }
 }
 async sysctl(key,value){
  if(!(key in this.sysctls)){this.sysctls[key]=String(await this.run('sysctl',['-n',key])).trim();await this.save();}
  await this.run('sysctl',['-w',`${key}=${value}`]);
 }
 async restoreSysctls(){for(const [key,value] of Object.entries(this.sysctls)){const expected=/[./]rp_filter$/.test(key)?'2':'0';const actual=await this.run('sysctl',['-n',key]).catch(()=>null);if(actual?.trim()===expected)await this.run('sysctl',['-w',`${key}=${value}`]);delete this.sysctls[key];}}
 async readFirewallSignature(){return transitFirewallSignature(await this.run('nft',['-j','-s','-t','list','table','inet',TRANSIT_TABLE]));}
 async routeTable(table){
  let text;try{text=await this.run('ip',['-N','-j','-4','route','show','table',String(table)]);}catch(error){if(!missingRouteTable(error))throw error;return [];}
  const rows=JSON.parse(text);
  if(rows.some(route=>!['242',242].includes(route.protocol)))throw Error('Transit routing tables are already in use.');
  return rows;
 }
 async ensureRoutes(table,specifications,snapshot){
  let rows=snapshot;const guard={dst:'default',type:'unreachable',metric:32760};
  if(!rows || [guard,...specifications].some(spec=>!rows.some(row=>routeMatches(row,spec))))rows=await this.routeTable(table);
  if(!rows.some(row=>routeMatches(row,guard)))await this.run('ip',['-4','route','replace','unreachable','default','metric','32760','protocol','242','table',String(table)]);
  for(const spec of specifications){
   if(rows.some(row=>routeMatches(row,spec)))continue;
   await this.run('ip',['-4','route','replace',spec.dst,...(spec.gateway?['via',spec.gateway]:[]),'dev',spec.dev,...(spec.gateway?['onlink']:[]),...(spec.metric?['metric',String(spec.metric)]:[]),'protocol','242','table',String(table)]);
  }
 }
 async returnRoutes(config,snapshot){
  const automatic=normalizeTransit(config).mode==='auto';
  await this.ensureRoutes(RETURN_ROUTE_TABLE,(automatic?['default']:config.subnets).map(dst=>({dst,gateway:config.returnGateway,dev:config.interface,metric:automatic?10:0})),snapshot);
 }
 async integrity(config){
  if(this.now()-this.integrityAt<this.integrityInterval)return;
  // Refuse a foreign policy-rule conflict before repairing owned state.
  await this.rules(true,true);
  for(const [,table] of routePairs)await this.routeTable(table);
  let signature;try{signature=await this.readFirewallSignature();}catch(error){if(!/No such file or directory/.test(String(error.stderr || error.message)))throw error;}
  if(!this.firewallSignature || signature!==this.firewallSignature)await this.firewall(config);
  await this.rules(true);
  const values=[[`net/ipv4/conf/${config.interface}/rp_filter`,'2'],['net.ipv4.conf.all.send_redirects','0'],[`net/ipv4/conf/${config.interface}/send_redirects`,'0'],['net/ipv4/ip_forward','1']];
  const actual=(await this.run('sysctl',['-n',...values.map(([key])=>key)])).split(/\s+/);
  for(let i=0;i<values.length;i++)if(actual[i]!==values[i][1]){const [key,value]=values[i];if(key==='net/ipv4/ip_forward')await this.run('sysctl',['-w',`${key}=${value}`]);else await this.sysctl(key,value);}
  this.integrityAt=this.now();
 }
 async reconcileRoute(config=this.config){
  if(!config.enabled || config.suspended)return;
  await this.integrity(config);
  const snapshot=JSON.parse(await this.run('ip',['-N','-j','-4','route','show','table','all','protocol','242']));
  await this.returnRoutes(config,snapshot.filter(row=>Number(row.table)===RETURN_ROUTE_TABLE));
  let identity;
  try{identity=await this.run('ip',['-j','link','show','dev',TRANSIT_TUN]);if(!JSON.parse(identity).some(row=>row.flags?.includes('UP')))identity=null;}catch{identity=null;}
  await this.ensureRoutes(TRANSIT_ROUTE_TABLE,identity?[{dst:'default',dev:TRANSIT_TUN,metric:10}]:[],snapshot.filter(row=>Number(row.table)===TRANSIT_ROUTE_TABLE));
  if(!identity){this.tunIdentity=null;return;}
  if(this.tunIdentity!==identity)await this.sysctl(`net.ipv4.conf.${TRANSIT_TUN}.rp_filter`,2);
  this.tunIdentity=identity;
 }
 reconcile(){return this.serial(async()=>{try{const before=this.tunIdentity;await this.reconcileRoute();if(this.config.enabled && before!==this.tunIdentity)await this.save();this.error=null;}catch(error){this.error='Transit network integrity could not be restored.';throw error;}});}
 async install(config){
  this.tunIdentity=null;this.integrityAt=-Infinity;
  if(!config.enabled){const existing=await this.run('nft',['list','table','inet',TRANSIT_TABLE]).then(()=>true).catch(()=>false);if(!existing && !Object.keys(this.sysctls).length){const rows=JSON.parse(await this.run('ip',['-j','-4','rule','show']));if(!rows.some(row=>routePairs.some(([,table,priority])=>Number(row.priority)===priority && Number(row.table)===table)))return;}await this.rules(false);await this.firewall(config);for(const [,table] of routePairs)await this.run('ip',['-4','route','flush','table',String(table)]).catch(()=>{});await this.restoreSysctls();return;}
  for(const [,table] of routePairs){const routes=JSON.parse(await this.run('ip',['-N','-j','-4','route','show','table',String(table)]).catch(()=> '[]'));if(routes.some(route=>route.protocol!==undefined && !['242',242].includes(route.protocol)))throw Error('Transit routing tables are already in use.');}
  await this.rules(true,true);
  await this.firewall(config);
  for(const [,table] of routePairs)await this.run('ip',['-4','route','replace','unreachable','default','metric','32760','protocol','242','table',String(table)]);
  await this.rules(true);
  await this.run('ip',['-4','route','flush','table',String(RETURN_ROUTE_TABLE),'type','unicast']);
  await this.sysctl(`net/ipv4/conf/${config.interface}/rp_filter`,2);
  await this.sysctl('net.ipv4.conf.all.send_redirects',0);
  await this.sysctl(`net/ipv4/conf/${config.interface}/send_redirects`,0);
  await this.run('sysctl',['-w','net.ipv4.ip_forward=1']);
  await this.reconcileRoute(config);
 }
 async suspend({persistent=false}={}){return this.serial(async()=>{if(this.config.enabled && persistent){this.config={...this.config,suspended:true};await this.firewall(this.config);await this.save();}if(this.config.enabled)await this.run('ip',['-4','route','del','default','dev',TRANSIT_TUN,'metric','10','table',String(TRANSIT_ROUTE_TABLE)]).catch(()=>{});});}
}

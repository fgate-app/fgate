import {AUTO_GROUP_ID} from './auto-group.js';
export const TRANSIT_LOCAL_DESTINATIONS=['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','169.254.0.0/16','224.0.0.0/4','255.255.255.255/32'];
export const TRANSIT_TUN='Meta';
export const TRANSIT_EXCLUDED_SOURCES=['0.0.0.0/8','127.0.0.0/8','169.254.0.0/16','198.18.0.0/15','224.0.0.0/3'];
export const TRANSIT_TABLE='freedomgate_transit';
export const TRANSIT_MARK=0x46470100,RETURN_MARK=0x46470101;
export const TRANSIT_ROUTE_TABLE=16470,RETURN_ROUTE_TABLE=16471;
export const TRANSIT_ROUTE_PRIORITY=8970,RETURN_ROUTE_PRIORITY=8971;
export function ipv4Network(value){
 const match=/^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(String(value || '').trim());
 if(!match)return null;const octets=match[1].split('.').map(Number),prefix=match[2]===undefined?32:Number(match[2]);
 if(octets.some(n=>n>255)||prefix<0||prefix>32)return null;
 const address=octets.reduce((n,x)=>((n<<8)+x)>>>0,0),mask=prefix===0?0:(0xffffffff<<(32-prefix))>>>0,first=(address&mask)>>>0,last=(first|~mask)>>>0;
 const format=n=>[n>>>24,(n>>>16)&255,(n>>>8)&255,n&255].join('.');
 return {address:format(address),first,last,prefix,cidr:format(first)+'/'+prefix};
}
export function networksOverlap(a,b){return !!a && !!b && a.first<=b.last && b.first<=a.last;}
export function normalizeTransit(input={},uplink=''){
 const value=input && typeof input==='object' && !Array.isArray(input)?input:{};
 return {enabled:value.enabled===true,mode:value.mode ?? (Array.isArray(value.subnets) && value.subnets.length?'manual':'auto'),interface:value.interface ?? uplink,subnets:Array.isArray(value.subnets)?[...value.subnets]:[],returnGateway:value.returnGateway ?? '',routeId:value.routeId ?? AUTO_GROUP_ID};
}
export function validateTransit(input,{uplink='',interfaces=[],ownNetworks=[],checkInterfaces=true}={}){
 const value=normalizeTransit(input,uplink);
 if(input?.enabled!==undefined && typeof input.enabled!=='boolean')throw Error('Transit enablement must be a boolean.');
 if(!['auto','manual'].includes(value.mode))throw Error('Select automatic transit or a subnet restriction.');
 if(!value.enabled)return value;
 const iface=interfaces.find(row=>row.name===value.interface);
 if(!/^[a-zA-Z0-9_.:-]{1,15}$/.test(value.interface) || checkInterfaces && (!iface || iface.type==='other') || value.interface==='lo' || value.interface===TRANSIT_TUN)throw Error('Select an existing transit interface.');
 if(input.subnets!==undefined && !Array.isArray(input.subnets) || value.subnets.length>16 || value.subnets.some(subnet=>typeof subnet!=='string' || !subnet.trim() || subnet.length>64))throw Error('Specify up to 16 transit IPv4 subnets.');
 // Inactive restrictions are drafts, not an input to capture or routing.
 // Keep them editable, but validate CIDR semantics only when enabled.
 let subnets=value.subnets;
 if(value.mode==='manual'){
  if(!subnets.length)throw Error('Specify between 1 and 16 transit IPv4 subnets.');
  subnets=subnets.map(ipv4Network);
  if(subnets.some(n=>!n || n.prefix<8 || n.first<0x01000000 || n.last>=0xe0000000 || networksOverlap(n,ipv4Network('198.18.0.0/15')) || networksOverlap(n,ipv4Network('127.0.0.0/8')) || networksOverlap(n,ipv4Network('169.254.0.0/16'))))throw Error('Specify valid unicast transit IPv4 subnets.');
  if(subnets.some((a,i)=>subnets.some((b,j)=>j<i && networksOverlap(a,b))))throw Error('Transit source subnets must not overlap.');
 }
 if(ownNetworks.some(own=>own.interface===value.interface || value.mode==='manual' && subnets.some(subnet=>networksOverlap(subnet,ipv4Network(own.subnet)))))throw Error('Transit and DHCP networks must use separate interfaces and non-overlapping subnets.');
 const gateway=ipv4Network(value.returnGateway);
 if(!gateway || gateway.first<0x01000000 || gateway.first>=0xe0000000 || gateway.address.startsWith('127.') || gateway.prefix!==32 || value.returnGateway.includes('/') || checkInterfaces && !interfaces.find(row=>row.name===value.interface)?.addresses?.some(address=>{const network=ipv4Network(address);return network && gateway.first>network.first && gateway.first<network.last && gateway.address!==network.address;}))throw Error('Specify a return gateway reachable on the transit interface.');
 if(typeof value.routeId!=='string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value.routeId))throw Error('Select a transit gateway or group.');
 return {...value,subnets:value.mode==='manual'?subnets.map(n=>n.cidr):subnets,returnGateway:gateway.address};
}
// Derive host/DHCP exclusions on this device; never store them in portable settings.
export function transitConfig(setup,interfaces=[]){
 const value=normalizeTransit(setup?.transit,setup?.uplink?.interface);
 const own=[...(setup?.client?.enabled!==false || setup?.client?.type==='ethernet'?[setup?.client?.subnet]:[]),...(setup?.wired?.enabled?[setup.wired.subnet]:[])];
 const host=interfaces.flatMap(row=>row.addresses || []).map(address=>ipv4Network(address)).filter(Boolean).map(ip=>ip.address+'/32');
 const excludedSources=[...new Set([...TRANSIT_EXCLUDED_SOURCES,...own.filter(Boolean),...host].map(address=>ipv4Network(address)?.cidr).filter(Boolean))];
 const onLinkSubnets=[...new Set((interfaces.find(row=>row.name===value.interface)?.addresses || []).map(address=>ipv4Network(address)?.cidr).filter(Boolean))];
 return {...value,excludedSources,onLinkSubnets};
}
export function transitContains(setup,address){
 const config=transitConfig(setup),ip=ipv4Network(address);
 if(!config.enabled || !ip || ip.prefix!==32)return false;
 const excluded=setup.transit.excludedSources || config.excludedSources;
 if(excluded.some(subnet=>networksOverlap(ip,ipv4Network(subnet))))return false;
 return config.mode==='auto' || config.subnets.some(subnet=>networksOverlap(ip,ipv4Network(subnet)));
}

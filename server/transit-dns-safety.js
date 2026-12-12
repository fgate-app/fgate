import {TRANSIT_DNS_ERROR,TRANSIT_DNS_MESSAGE,dnsErrorDetails} from '../shared/dns-errors.js';
export {TRANSIT_DNS_ERROR,TRANSIT_DNS_MESSAGE} from '../shared/dns-errors.js';
import {ipv4Network,networksOverlap,TRANSIT_LOCAL_DESTINATIONS} from '../shared/network-transit.js';

// Transit capture deliberately leaves local destinations on the physical LAN.
// A fake address in these networks cannot reach the DNS-owning TUN instance.

export function validateTransitDns(dns,{transit,lanSubnets=[]}={}){
 if(!transit?.enabled || dns?.['enhanced-mode']!=='fake-ip')return;
 const range=dns['fake-ip-range'],pool=ipv4Network(range);
 const conflicts=[...TRANSIT_LOCAL_DESTINATIONS,...lanSubnets,...(transit.onLinkSubnets || []),...(transit.mode==='manual'?transit.subnets || []:[])];
 const conflict=conflicts.find(value=>networksOverlap(pool,ipv4Network(value)));
 if(!conflict)return;
 const parameters={range,conflict};
 const error=new Error(TRANSIT_DNS_MESSAGE.replace(/\{(\w+)\}/g,(_,key)=>parameters[key]));
 Object.assign(error,dnsErrorDetails({code:TRANSIT_DNS_ERROR,parameters}));
 throw error;
}

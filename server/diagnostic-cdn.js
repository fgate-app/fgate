import {BlockList,isIP} from 'node:net';
// Only addresses observed for the tested website; never the local proxy socket,
// DNS resolver address, server endpoint or a fresh DNS lookup.
export function diagnosticCdn(target,snapshot,{fakeIpRanges=[]}={}){
 const synthetic=new BlockList();
 for(const range of ['198.18.0.0/15',...fakeIpRanges]){try{const [ip,bits]=range.split('/'),family=isIP(ip);if(family)synthetic.addSubnet(ip,Number(bits),'ipv'+family);}catch{}}
 const addresses=new Map(),add=(address,observation)=>{if(isIP(address || '') && addresses.size<128){if(!addresses.has(address))addresses.set(address,new Set());addresses.get(address).add(observation);}};
 for(const [field,observation] of [['attempts','gateway-target'],['uplinkControl','direct-target'],['transfer','transfer-target']])for(const attempt of (field==='attempts'?target.attempts:target[field]?.attempts) || []){
  add(attempt.pathObservation?.target?.address,observation);
  for(const hop of attempt.redirects || [])add(hop.pathObservation?.target?.address,'redirect-target');
 }
 for(const field of ['dnsMatrix','gatewayDnsMatrix','localDns'])for(const attempt of target[field]?.attempts || [])for(const answer of attempt.answers || [])if(['A','AAAA'].includes(answer.type))add(answer.value,field==='dnsMatrix'?'direct-dns-answer':'gateway-dns-answer');
 const metadata=snapshot.metadata;
 return {metadata,addresses:[...addresses].map(([address,observations])=>({address,observations:[...observations],...(synthetic.check(address,'ipv'+isIP(address))?{...metadata,state:'unavailable',reason:'synthetic-dns-address',matchedCidr:null}:snapshot.lookup(address))})),reason:addresses.size?null:'target-ip-unobserved'};
}

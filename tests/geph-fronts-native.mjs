// Public CDN-front DNS/TLS checks only. No Geph account RPCs or signed-route calls.
import {lookup} from 'node:dns/promises';import {readFileSync,writeFileSync} from 'node:fs';
import {parse} from 'yaml';import {dnsMatrixProviders} from '../server/dns-matrix-catalog.js';import {requestGatewayDns} from '../server/gateway-dns-matrix.js';import {allocateDiagnosticTcpPort} from '../server/diagnostic-port.js';import {selectSniAddress} from '../server/sni-diagnostics.js';
const output=process.argv[2];if(!output)throw Error('An explicit output file is required.');
const cfg=parse(readFileSync('/var/lib/freedomgate/mihomo/config.yaml','utf8')),direct=cfg.listeners.find(x=>x.name.startsWith('fg-geo-')&&x.proxy==='DIRECT');if(!direct)throw Error('Direct diagnostic listener is unavailable.');
const bootstrap=JSON.parse(readFileSync(new URL('../server/geph/bootstrap.json',import.meta.url)));const hosts=[...new Set(Object.values(bootstrap.broker.priority_race).filter(x=>x.fronted).map(x=>new URL(x.fronted.front).hostname))];
const providers=dnsMatrixProviders();const report={recordedAt:new Date().toISOString(),accountRequests:0,systemSettingsChanged:false,path:'existing DIRECT diagnostic listener',pathPacketCapture:false,resolverCatalog:true,limits:['CDN front hostnames only; not bridge addresses or account RPCs.','TLS uses the existing Python/OpenSSL diagnostic worker, not the Geph TLS fingerprint.','Different CDN DNS answers alone are not proof of filtering.'],fronts:[]};
for(const host of hosts){
 const row={host,dns:[]};let timer;const system=await Promise.race([lookup(host,{all:true}).catch(()=>null),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),4000);})]);clearTimeout(timer);row.systemDns={available:!!system,ipv4:system?.filter(x=>x.family===4).length||0,ipv6:system?.filter(x=>x.family===6).length||0};let peer;
 for(const provider of providers)for(const qtype of [1,28]){
  const proxy={port:direct.port,secret:direct.users[0].password,localPort:await allocateDiagnosticTcpPort()};
  try{const result=await requestGatewayDns({provider,transport:'doh',name:host,qtype,repeat:1,proxy},{});const addresses=(result.answers||[]).filter(x=>x.type===(qtype===1?'A':'AAAA')).map(x=>x.value);row.dns.push({provider:provider.id,type:qtype===1?'A':'AAAA',state:result.state,rcode:result.rcode,addressCount:addresses.length,systemOverlap:system?addresses.filter(x=>system.some(y=>y.address===x)).length:null});peer ||= selectSniAddress(result);}catch{row.dns.push({provider:provider.id,type:qtype===1?'A':'AAAA',state:'unavailable'});}
 }
 if(peer){try{const result=await requestGatewayDns({name:host,address:peer,version:'1.3',proxy:{port:direct.port,secret:direct.users[0].password,localPort:await allocateDiagnosticTcpPort()}},{worker:'tls'});row.tls={state:result.state,failedStage:result.failedStage||null,reason:result.reason||null,certificateVerification:result.certificateVerification,negotiatedVersion:result.negotiatedVersion||null,httpStatus:result.httpStatus||null};}catch{row.tls={state:'unavailable'};}}else row.tls={state:'unavailable',reason:'no-public-ipv4-answer'};
 report.fronts.push(row);console.log(JSON.stringify(row));
}
writeFileSync(output,JSON.stringify(report,null,2)+'\n',{mode:0o600});

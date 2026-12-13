import {diagnosticSummary} from '../../../shared/diagnostic-summary.js';
import {diagnosticHosting} from '../lib/diagnostic-hosting.js';
import {proxyFlowMessages} from '../../../shared/proxy-flow-evidence.js';

// Reports contain documentation-only addresses and public example domains.
// Texts are produced by the application's summary/evidence functions.
export const providers=[{id:'demo',name:'Example DNS'},{id:'secondary',name:'Example DNS 2'}];
export const good={url:'https://example.com/',outcome:'ok',routeVerified:true};
export const failed={url:'https://example.org/',outcome:'failed',observation:'timeout'};
const cases=(values,build)=>values.map(value=>({name:String(value),report:build(value)}));
const fieldCases=(field,values,build)=>cases(values,value=>({[field]:build(value)}));
const variant=(name,report)=>({name,report});
const states=['ok','partial','failed','unavailable'];
const probeReasons=['configuration-changed','path-mismatch','http3-tool-unavailable','http3-unconfirmed','http3-probe-unavailable','tls-version-unavailable','tls-probe-unavailable','transport-error','path-unverified','resolver-ipv6-unavailable','gateway-ipv6-unavailable','route-unavailable','timeout','budget-exhausted','gateway-udp-unavailable','permission-denied','dns-address-unavailable','dns-unavailable','baseline-unavailable','certificate-error','tls-alert','tls-error','unexpected-eof','connection-reset','connect-error','connection-refused','transport-unavailable','gateway-probe-unavailable','invalid-response'];
const probeRows=probeReasons.map(reason=>({state:'unavailable',reason}));
const dnsGood={provider:'demo',transport:'doh',qtype:'A',family:4,state:'ok',rcode:0,routeVerified:true,answers:[{type:'A',value:'192.0.2.10'}]};
const dnsRows=[dnsGood,{...dnsGood,answers:[]},{...dnsGood,state:'failed',rcode:3},{...dnsGood,state:'failed',rcode:2},...probeRows.map(row=>({...dnsGood,rcode:undefined,...row})),{...dnsGood,routeVerified:false}];
const dnsCases=field=>[
 ...cases(states,state=>({[field]:{attempts:state==='ok'?[dnsGood]:state==='failed'?[{...dnsGood,state:'failed',rcode:3}]:state==='partial'?dnsRows:[{...dnsGood,state:'unavailable',rcode:undefined,reason:'timeout'}]}})),
 variant('No query results',{[field]:{attempts:[]}}),variant('Settings changed',{[field]:{attempts:dnsRows,path:{configChanged:true}}}),
];
const sniGood={provider:'demo',kind:'foreign-sni',address:'192.0.2.10',servername:'example.com',state:'ok',routeVerified:true};
const sniCases=field=>[
 variant('Name change succeeded',{[field]:{comparisons:[{provider:'demo',state:'observed',experimentState:'ok'}],attempts:[sniGood]}}),
 variant('Name change failed',{[field]:{comparisons:[{provider:'demo',state:'observed',experimentState:'failed'}],attempts:[{...sniGood,state:'failed',reason:'tls-alert'}]}}),
 variant('Incomplete controls',{[field]:{comparisons:[{provider:'demo',state:'observed',experimentState:'ok'}],attempts:[sniGood,{...sniGood,kind:'target-own-ip',state:'unavailable',reason:'dns-address-unavailable'}]}}),
 variant('All request messages',{[field]:{comparisons:[],attempts:[...['baseline-before','foreign-sni','baseline-after','target-own-ip','control-on-target-ip','other'].map(kind=>({...sniGood,kind})),...probeRows.map(row=>({...sniGood,...row})),{...sniGood,state:'failed'},{...sniGood,state:'unavailable'},{...sniGood,routeVerified:false},{...sniGood,resolution:{state:'unavailable',reason:'dns-unavailable'}}]}}),
 variant('Settings changed',{[field]:{path:{configChanged:true},attempts:[sniGood]}}),
];
const tlsReasons=['fingerprint-combination-unsupported','record-runtime-unsupported','record-already-enabled','unsupported-record-transport','unsupported-fingerprint-settings','unsupported-fingerprint-engine','unsupported-fingerprint-transport','fingerprint-wrapper-unavailable','fingerprint-runtime-unavailable','endpoint-tcp-unreachable','baseline-working','baseline-inconclusive','configuration-changed','budget-exhausted'];
const tlsCases=field=>[
 ...fieldCases(field,tlsReasons,reason=>({outcome:'unavailable',reason})),
 ...fieldCases(field,states,outcome=>({outcome,recommendations:outcome==='ok'?['chrome']:[],results:states.map(state=>({label:state==='ok'?'Chrome':'Firefox',state}))})),
 variant('Recommendation available',{[field]:{outcome:'ok',recommendations:field==='tlsRecords'?['two-records']:['chrome','firefox'],actionId:'demo-action',results:[{label:'Chrome',state:'ok'}]}}),
 {name:'Applied — restore available',applied:true,report:{[field]:{outcome:'ok',recommendations:field==='tlsRecords'?['two-records']:['chrome'],actionId:'demo-action',results:[]}}},
];
const flowRows=Object.keys(proxyFlowMessages).map(code=>({evidence:{code}}));
const websiteCases=[
 variant('All websites opened',{attempts:[good]}),variant('Some failed',{attempts:[good,failed]}),
 variant('Some inconclusive',{attempts:[good,{...failed,outcome:'unavailable',observation:undefined}]}),variant('None opened',{attempts:[failed]}),variant('No evidence',{attempts:[]}),
 ...cases(['certificate-error','tls-error','tls-alert','timeout','connect-error','connection-reset','unexpected-eof','not-run'],observation=>({attempts:[{...failed,observation}]})),
 ...cases(['proxy-connect','local-listener','tls'],id=>({attempts:[{...failed,stages:[{id,state:'failed'}]}]})),
 ...cases([302,503],status=>({attempts:[{...failed,stages:[{id:'http',status}]}]})),
 variant('Unverified route',{attempts:[{...good,routeVerified:false}]}),variant('Wrong route',{attempts:[{...good,pathObservation:{state:'mismatch'}}]}),
 ...cases(['redirect-loop','redirect-limit','redirect-target-unsupported','redirect-unavailable'],observation=>({attempts:[{...failed,outcome:'unavailable',observation,redirects:[{url:'https://example.com/',nextUrl:'https://example.org/'}]}]})),
 variant('Settings changed',{attempts:[good],path:{configChanged:true}}),
 variant('Local connection failed',{gatewayKind:'direct',attempts:[failed],transfer:{attempts:[{outcome:'failed'}]}}),
];
const endpointRows=[{address:'192.0.2.10',state:'ok'},{address:'2001:db8::10',state:'unstable'},...['refused','timeout','unknown'].map(reason=>({address:'192.0.2.11',state:'failed',attempts:[{reason}]}))];
const captureCases=[{state:'unavailable'},{state:'observed',probeCorrelated:true,packets:[{direction:'inbound',flags:['RST']}]},{state:'observed',probeCorrelated:true,packets:[{direction:'inbound',flags:['SYN','ACK']}]},{state:'observed',probeCorrelated:true,packets:[{direction:'inbound',flags:['ACK']}]},{state:'observed',probeCorrelated:true,packets:[]}];
const protocolCases=[
 ...fieldCases('protocols',states,outcome=>({outcome,protocols:{tcp:{state:outcome==='ok' || outcome==='partial'?'available':'unavailable',evidence:'website-response'},udp:{state:outcome==='ok'?'available':'unavailable',evidence:'dns-response'}}})),
 ...fieldCases('protocols',['tor-tcp-only','lantern-tcp-only','geph-tcp-only'],reason=>({outcome:'partial',protocols:{tcp:{state:'available',evidence:'website-response'},udp:{state:'unsupported',reason}}})),
 variant('Request failures',{protocols:{outcome:'unavailable',attempts:probeRows.map(row=>({...row,transport:'udp'}))}}),
];
const hostingMetadata={loaded:true,fetchedAt:'2026-12-05T13:14:15Z',sha256:'1234567890abcdef'};
const hostingAddress=(state,extra={})=>({address:'192.0.2.10',state,...extra});
export const diagnosticCatalogs={
 dnsIdentity:{id:'dns-identity',variants:['unavailable','same','different','partial'].map(kind=>variant(kind,{dnsIdentity:{outcome:kind==='unavailable'?'unavailable':kind==='partial'?'partial':'observed',comparisons:kind==='unavailable'?[]:[{state:'observed',identityAnswerDiffers:kind==='different'}]}}))},
 hosting:{id:'website-hosting',summarize:report=>[diagnosticHosting(report.cdn)],variants:[
  variant('No server address',{cdn:{metadata:hostingMetadata,addresses:[]}}),
  variant('Cloudflare found',{cdn:{metadata:hostingMetadata,addresses:[hostingAddress('in-source')]}}),
  variant('Mixed server addresses',{cdn:{metadata:hostingMetadata,addresses:[hostingAddress('in-source'),{address:'192.0.2.11',state:'not-in-source'}]}}),
  variant('Other hosting possible',{cdn:{metadata:hostingMetadata,addresses:[hostingAddress('not-in-source')]}}),
  variant('Substitute DNS address',{cdn:{metadata:hostingMetadata,addresses:[hostingAddress('unavailable',{reason:'synthetic-dns-address'})]}}),
  variant('List unavailable',{cdn:{metadata:{loaded:false},addresses:[hostingAddress('unavailable')]}}),
  variant('Partly identified',{cdn:{metadata:hostingMetadata,addresses:[hostingAddress('in-source'),{address:'192.0.2.11',state:'unavailable'}]}}),
  variant('Old reference list',{cdn:{metadata:{...hostingMetadata,stale:true},addresses:[hostingAddress('in-source')]}}),
 ]},
 websites:{id:'websites',variants:websiteCases},
 configuration:{id:'configuration',variants:[variant('Changed during the check',{path:{configChanged:true}})]},
 blocklist:{id:'blocklist',variants:fieldCases('blocklist',['listed','not-listed','unavailable'],state=>({state,source:'Example list',ref:'1234567890',updatedAt:'2026-12-05T00:00:00Z',...(state==='listed'?{matchedDomain:'example.com'}:{})}))},
 xray:{id:'xray-connection',variants:fieldCases('xrayConnection',['secure-response','server-connect-failed','secure-handshake-failed','configuration-changed','unknown'],reason=>({state:reason==='secure-response'?'ok':reason==='unknown'?'unavailable':'failed',reason}))},
 serverDns:{id:'server-dns',variants:fieldCases('endpointControl',['ok','partial','failed'],state=>({bootstrap:{method:'doh',state}}))},
 serverResolvers:{id:'server-resolvers',variants:dnsCases('dnsMatrix').map(({name,report})=>variant(name,{endpointControl:{bootstrap:{state:'partial',resolvers:[{provider:'demo',attempts:report.dnsMatrix.attempts.map(row=>({...row,pathVerified:row.routeVerified}))}]}}}))},
 server:{id:'server',variants:[...fieldCases('endpointControl',states,state=>({port:443,results:state==='partial'?endpointRows:state==='ok'?[endpointRows[0]]:state==='failed'?endpointRows.slice(2):[]})),variant('Unsupported transport',{endpointControl:{reason:'unsupported-endpoint-transport'}})]},
 packets:{id:'packets',variants:cases(captureCases,tcpCapture=>({endpointControl:{results:[{address:'192.0.2.10',attempts:[{tcpCapture}]}]}})).map((row,i)=>({...row,name:['No packet evidence','Connection rejected','Handshake confirmed','Packets without handshake','No reply'][i]}))},
 serverRoute:{id:'server-route',variants:[variant('Reached and incomplete routes',{endpointRoute:{results:[{address:'192.0.2.10',targetReached:true,hopCount:8},{address:'192.0.2.11',lastReplyTtl:6},{address:'192.0.2.12'}]}}),variant('No replies',{endpointRoute:{results:[]}})]},
 fingerprints:{id:'tls-fingerprints',variants:tlsCases('tlsFingerprints')},
 records:{id:'tls-records',variants:tlsCases('tlsRecords')},
 strategies:{id:'proxy-strategies',variants:[...fieldCases('proxyStrategies',['tcp-unreachable','unsupported-strategy-client','configuration-changed'],reason=>({reason,outcome:'unavailable'})),...fieldCases('proxyStrategies',states,outcome=>({outcome,recommendations:outcome==='ok'?['demo']:[],results:[...states.map(state=>({label:'Example strategy',state,flows:flowRows})),...['endpoint-tcp-unreachable','baseline-working','baseline-inconclusive'].map(reason=>({label:'Example control',state:'unavailable',reason})),{label:'In progress',state:'running',attempts:probeRows}]}))]},
 pathComparison:{id:'path-comparison',variants:[...fieldCases('pathComparison',['no-control-gateway','no-verified-control','unsupported-comparison-client','endpoint-address-unavailable','configuration-changed','budget-exhausted'],reason=>({reason})),...fieldCases('pathComparison',['path-dependent','same-success','same-failure','inconclusive'],outcome=>({outcome,controlGatewayId:'demo',controlName:'Example control gateway',results:[{id:'direct-before',address:'192.0.2.10',state:'failed',reason:'endpoint-tcp-unreachable'},{id:'control',address:'192.0.2.10',state:'ok',flows:flowRows},{id:'direct-after',address:'192.0.2.10',state:'failed',attempts:[{flows:flowRows}]},{id:'control',state:'unavailable'}]}))]},
 internet:{id:'internet',variants:websiteCases.map(({name,report})=>variant(name,{uplinkControl:{attempts:report.attempts}}))},
 dnsDirect:{id:'dns-direct',variants:dnsCases('dnsMatrix')},dnsGateway:{id:'dns-gateway',variants:dnsCases('gatewayDnsMatrix')},
 sniDirect:{id:'sni-direct',variants:sniCases('sniControl')},sniGateway:{id:'sni-gateway',variants:sniCases('gatewaySniControl')},
 downloads:{id:'downloads',variants:fieldCases('transfer',states,state=>({attempts:[65536,1048576].map((expectedBytes,i)=>({expectedBytes,complete:state==='ok' || state==='partial' && i===0,routeVerified:true,outcome:state==='failed' || state==='partial' && i===1?'failed':'unavailable'}))}))},
 websiteData:{id:'downloads',variants:[...fieldCases('transfer',['complete','response-exceeds-sample-limit','failed'],observation=>({attempts:[{mode:'site-response',domain:'example.com',complete:observation==='complete',routeVerified:true,observation,outcome:observation==='failed'?'failed':'unavailable'}]})),variant('Settings changed',{transfer:{path:{configChanged:true},attempts:[{mode:'site-response',domain:'example.com',complete:true,routeVerified:true}]}})]},
 geph:{id:'geph',variants:fieldCases('gephConnection',['ok','failed','unavailable'],outcome=>({outcome}))},
 lantern:{id:'lantern',variants:fieldCases('lanternConnection',['ok','failed','unavailable'],outcome=>({outcome}))},
 tor:{id:'tor',variants:[...fieldCases('torConnection',['direct','snowflake'],mode=>({outcome:'ok',mode,attempts:[{mode,state:'ok'}]})),variant('Connection failed',{torConnection:{outcome:'failed',attempts:[{mode:'direct',state:'failed',reason:'bootstrap-timeout'},{mode:'snowflake',state:'failed'}]}})]},
 protocols:{id:'protocols',variants:protocolCases},
 mtu:{id:'mtu',variants:[...fieldCases('mtu',['wrapped-route','endpoint-address-unavailable','route-unavailable','route-changed','timeout'],reason=>({outcome:'unavailable',reason})),variant('Lower bound',{mtu:{outcome:'ok',lowerBound:1400}}),variant('Reported limit',{mtu:{outcome:'ok',reportedMtu:1280,attempts:[{packetBytes:1200,state:'ok'},...['local-size-limit','icmp-size-limit','ping-unavailable','permission-denied','timeout'].map(reason=>({packetBytes:1500,state:reason.includes('size-limit')?'limited':'unavailable',reason,mtu:1280}))]}})]},
 http3:{id:'http3',variants:[...fieldCases('http3',['ok','failed','unavailable'],outcome=>({outcome,attempts:[{state:outcome,routeVerified:true}]})),variant('All request messages',{http3:{outcome:'unavailable',attempts:probeRows}})]},
 tlsVersions:{id:'tls-versions',variants:[variant('Both versions and request failures',{tlsVersions:{outcome:'partial',address:'192.0.2.10',attempts:[{version:'1.2',state:'ok'},...probeRows.map(row=>({...row,version:'1.3'})),{version:'1.3',state:'failed'},{version:'1.3',state:'unavailable'}]}}),variant('No verified address',{tlsVersions:{outcome:'unavailable',attempts:[]}})]},
 pairedTransfer:{id:'paired-transfer',variants:fieldCases('pairedTransfer',['ok','partial','failed','unavailable'],outcome=>({outcome,results:[{id:'direct',state:'ok',attempts:[{bytes:65536,durationMs:120}]},...['configuration-changed','path-unverified','timeout'].map(reason=>({id:'gateway',state:'unavailable',reason}))]}))},
 speedtest:{id:'speedtest',variants:[variant('Measured',{speedtest:{state:'completed',outcome:'ok',metrics:{downloadMbps:48.2,uploadMbps:12.4,responseMs:36}}}),variant('Not measured and request failures',{speedtest:{state:'completed',outcome:'unavailable',attempts:probeRows.map(row=>({...row,kind:'download',outcome:'failed'}))}}),variant('Partial measurement',{speedtest:{state:'completed',outcome:'partial',metrics:{downloadMbps:12}}}),variant('Interrupted',{speedtest:{state:'interrupted',outcome:'unavailable'}})]},
 repeatedServer:{id:'investigation-server',variants:[variant('Repeated IP checks',{failureInvestigation:{endpointControl:{port:443,results:endpointRows}},phase:'investigation'})]},
 repeatedPackets:{id:'investigation-packets',variants:captureCases.map((tcpCapture,i)=>variant(`Packet result ${i+1}`,{failureInvestigation:{endpointControl:{results:[{attempts:[{tcpCapture}]}]}},phase:'investigation'}))},
 investigation:{id:'server-investigation',variants:[variant('Proxy failure investigation',{failureInvestigation:{endpointControl:{port:443,results:endpointRows}},phase:'investigation'})]},
};

export function catalogCards(key){
 const {id,variants,summarize=report=>diagnosticSummary(report,{providers})}=diagnosticCatalogs[key];
 return variants.flatMap(({name,report,applied=false},index)=>summarize(report).filter(card=>card.id===id).map(card=>({name:`${index+1}. ${name}`,card,report,applied})));
}

const pick=(key,index=0)=>diagnosticCatalogs[key].variants[index].report;
export const allChecksReport={
 ...pick('dnsIdentity',2),
 gatewayKind:'proxy',domains:['example.com','example.org','example.net'],attempts:[good,failed,{url:'https://example.net/',outcome:'unavailable'}],
 egressIdentity:{ip:'192.0.2.42',country:'Netherlands',city:'Amsterdam',provider:'Example network',asn:'AS64496'},
 endpointControl:{port:443,bootstrap:{state:'ok',resolvers:[{provider:'demo',attempts:[{...dnsGood,pathVerified:true}]}]},results:[{address:'192.0.2.10',state:'ok',attempts:[{tcpCapture:captureCases[2]}]}]},
 mtu:{outcome:'ok',lowerBound:1400,attempts:[{packetBytes:1400,state:'ok'},{packetBytes:1500,state:'limited',reason:'icmp-size-limit',mtu:1400}]},
 tlsFingerprints:{outcome:'unavailable',reason:'baseline-working'},tlsRecords:{outcome:'unavailable',reason:'baseline-working'},
 protocols:{outcome:'partial',protocols:{tcp:{state:'available',evidence:'website-response'},udp:{state:'unavailable'}},attempts:[{transport:'udp',state:'unavailable',reason:'timeout'}]},
 speedtest:{state:'completed',outcome:'ok',metrics:{downloadMbps:48.2,uploadMbps:12.4,responseMs:36}},
 pairedTransfer:{outcome:'partial',results:[{id:'direct',state:'ok',attempts:[{bytes:65536,durationMs:120}]},{id:'gateway',state:'unavailable',reason:'path-unverified'}]},
 targetReports:['example.com','example.org','example.net'].map((domain,i)=>({domain,attempts:[{...(i===0?good:i===1?failed:{outcome:'unavailable'}),url:`https://${domain}/` }],
  ...pick('blocklist',i),...pick('internet',i===0?0:3),...pick('dnsDirect',i===0?0:2),...pick('dnsGateway',i===0?0:3),...pick('sniDirect',i),...pick('sniGateway',i),
  ...pick('websiteData',i),tlsVersions:{outcome:i===0?'ok':'partial',address:'192.0.2.10',attempts:[{version:'1.2',state:'ok'},{version:'1.3',state:i===0?'ok':'failed',reason:i===0?undefined:'tls-alert'}]},http3:{outcome:i===0?'ok':'unavailable',attempts:[{state:i===0?'ok':'unavailable',reason:i===0?undefined:'http3-unconfirmed'}]},
 })).map(row=>structuredClone(row)),progress:{state:'completed',steps:[]},
};

// Keep every per-domain request consistent with the heading above its results.
for(const target of allChecksReport.targetReports){
 for(const field of ['uplinkControl','transfer'])for(const row of target[field]?.attempts || []){
  if(row.url)row.url=`https://${target.domain}/`;
  if(row.domain)row.domain=target.domain;
 }
 for(const field of ['sniControl','gatewaySniControl'])for(const row of target[field]?.attempts || [])if(row.servername)row.servername=target.domain;
}

for(const target of allChecksReport.targetReports){
 for(const field of ['dnsMatrix','gatewayDnsMatrix'])target[field].attempts.push({...dnsGood,provider:'secondary'});
}
allChecksReport.endpointControl.bootstrap.resolvers.push({provider:'secondary',attempts:[{...dnsGood,pathVerified:true}]});

// A loaded reference exercises the date/time shown alongside domain findings.
allChecksReport.targetReports[0].cdn={metadata:{loaded:true,reference:'https://www.cloudflare.com/ips/',fetchedAt:'2026-12-05T13:14:15Z',sha256:'1234567890abcdef',stale:false},addresses:[]};

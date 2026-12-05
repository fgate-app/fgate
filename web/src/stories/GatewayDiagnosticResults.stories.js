import {ref} from 'vue';
import './diagnostic-catalog.css';
import GatewayDiagnosticFinding from '../components/GatewayDiagnosticFinding.vue';
import GatewayDiagnosticFindings from '../components/GatewayDiagnosticFindings.vue';
import {usePreferences} from '../preferences.js';
import {catalogCards} from './diagnostic-fixtures.js';

export default {
 title:'Diagnostics/Check texts',component:GatewayDiagnosticFinding,
 parameters:{layout:'padded'},
 render:args=>({components:{GatewayDiagnosticFinding,GatewayDiagnosticFindings},setup(){
  const {t}=usePreferences();
  const examples=catalogCards(args.kind),applied=ref(Object.fromEntries(examples.flatMap((example,index)=>example.applied?[[index+'fingerprints',true],[index+'records',true]]:[])));
  const apply=(index,kind,value)=>{applied.value[index+kind]=value!=='restore';};
  return {examples,t,applied,apply,profile:{subscriptionId:'demo-subscription'}};
 },template:`<div class="diagnostic-text-catalog">
  <h2>{{t(examples[0]?.card.title || '')}}</h2>
  <section v-for="(example,index) in examples" :key="index" class="diagnostic-text-example">
   <h3>{{example.name}}</h3>
   <GatewayDiagnosticFindings><GatewayDiagnosticFinding open :card="example.card" :report="example.report" :profile="profile"
    :fingerprint-applied="!!applied[index+'fingerprints']" :record-applied="!!applied[index+'records']"
    @apply="(kind,value)=>apply(index,kind,value)" /></GatewayDiagnosticFindings>
  </section>
 </div>`}),
};
const check=kind=>({args:{kind}});
export const WebsiteAvailability=check('websites');
export const ConnectionSettings=check('configuration');
export const Blocklist=check('blocklist');
export const XrayConnection=check('xray');
export const ServerDns=check('serverDns');
export const ServerResolvers=check('serverResolvers');
export const ServerReachability=check('server');
export const ServerPackets=check('packets');
export const ServerRoute=check('serverRoute');
export const TlsFingerprints=check('fingerprints');
export const TlsRecordSplitting=check('records');
export const DpiStrategies=check('strategies');
export const ConnectionPaths=check('pathComparison');
export const DirectInternet=check('internet');
export const DnsDirect=check('dnsDirect');
export const DnsGateway=check('dnsGateway');
export const SniDirect=check('sniDirect');
export const SniGateway=check('sniGateway');
export const FileDownloads=check('downloads');
export const WebsiteData=check('websiteData');
export const Geph=check('geph');
export const Lantern=check('lantern');
export const Tor=check('tor');
export const TcpAndUdp=check('protocols');
export const RouteMtu=check('mtu');
export const Http3=check('http3');
export const TlsVersions=check('tlsVersions');
export const PairedDownload=check('pairedTransfer');
export const Speedtest=check('speedtest');
export const FailureInvestigation=check('investigation');

export const RepeatedServerChecks=check('repeatedServer');
export const RepeatedPacketChecks=check('repeatedPackets');

export const WebsiteHosting=check('hosting');

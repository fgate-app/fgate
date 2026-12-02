// Private research adapter: reuse production ingress, identities and rule compiler.
import {readFileSync} from 'node:fs';
import {parse,stringify} from 'yaml';
import {ingressConfig} from '../server/access-points/runtime.js';
import {policyUsers} from '../server/access-points/identity.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {defaultDnsSettings} from '../server/dns-resolvers.js';
export function reversePolicyFixture(point,{externalPort=0,blockExternal=false,externalAddress=''}={}){
 const ingress=ingressConfig(point,20001,{mixedPort:17990,adguardPort:25353});
 const routes={profiles:[{id:'direct-fixture',engine:'direct',enabled:true}],configs:[],devices:[],groups:[{id:'blocked-fixture',entries:['full:blocked.fixture.test'],routeId:'block'},{id:'allowed-fixture',entries:['full:allowed.fixture.test','203.0.113.10'],routeId:'direct-fixture'}]};
 if(externalPort){routes.profiles.push({id:'external-fixture',engine:'mihomo',enabled:true});routes.configs.push({profile_id:'external-fixture',engine:'mihomo',config:JSON.stringify({mihomo:{type:'socks5',server:'127.0.0.1',port:externalPort,udp:false}})});routes.groups.push({id:'public-fixture',entries:['full:example.com'],routeId:blockExternal?'block':'external-fixture'});}
 const policy=parse(buildMihomoConfig(defaultDnsSettings,{mixedPort:17890,dnsPort:15353,controllerPort:19090,controllerSecret:'fixture-controller',remoteAccessEnabled:true,remoteUsers:policyUsers([point]),remotePort:17990},routes));
 policy.tun.enable=false;policy.dns.enable=false;policy.hosts={'allowed.fixture.test':'203.0.113.10','blocked.fixture.test':'203.0.113.10'};if(externalAddress)policy.hosts['example.com']=externalAddress;policy.rules=policy.rules.map(rule=>rule==='MATCH,DIRECT'?'MATCH,REJECT':rule);
 return {ingress,policy:stringify(policy)};
}
if(process.argv[1]?.endsWith('/xray-reverse-native-config.mjs')){const value=JSON.parse(readFileSync(0,'utf8'));process.stdout.write(JSON.stringify(reversePolicyFixture(value.point || value,value.options)));}

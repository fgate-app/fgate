import assert from 'node:assert/strict';
import {transitConfig} from '../shared/network-transit.js';
import {writeFileSync} from 'node:fs';
import {parse,stringify} from 'yaml';
import {Store} from '../server/store.js';
import {buildMihomoConfig} from '../server/mihomo.js';
import {multiDnsmasqConfig,multiNftConfig} from '../server/network-runtime.js';
const store=new Store(':memory:');try{
 const direct=store.profiles().find(p=>p.engine==='direct');
 const mode=process.env.FG_TRANSIT_MODE || 'manual';
 const transit=transitConfig({client:{subnet:'10.20.0.1/24'},transit:{enabled:true,mode,interface:'lan0',returnGateway:'192.168.77.1',routeId:direct.id,subnets:mode==='manual'?['192.168.77.0/24','192.168.88.0/24']:[]}},[{addresses:['192.168.77.2/24','10.99.0.1/24','10.20.0.1/24']}]);
 const settings={...store.dnsSettings(),enhancedMode:process.env.FG_TRANSIT_DNS_MODE || 'fake-ip'};
 const profiles=store.profiles().map(profile=>profile.engine===process.env.FG_TRANSIT_ACTIVE_GATEWAY?{...profile,enabled:true}:profile);
 const config=parse(buildMihomoConfig(settings,{controllerSecret:'isolated-test'}, {profiles,configs:[],groups:[],devices:[{identifier:'192.168.88.25',routeId:'missing'},{identifier:'10.20.0.24',routeId:direct.id}],transit}));
 assert.equal(config.dns['enhanced-mode'],settings.enhancedMode,'An unused enabled gateway must not change DNS mode');
 config.rules[config.rules.length-1]='MATCH,REJECT';
 config['interface-name']=process.env.FG_TRANSIT_SINGLE_INTERFACE==='1'?'lan0':'out0';config.tun['auto-route']=true;config.dns.listen='0.0.0.0:53053';config.dns.nameserver=['udp://10.99.0.2:53'];config.dns['default-nameserver']=['10.99.0.2'];config.dns['proxy-server-nameserver']=['udp://10.99.0.2:53'];config.dns['fake-ip-range']='198.18.0.1/16';
 const network={interface:'ap0',address:'10.20.0.1',subnet:'10.20.0.1/24',dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};
 writeFileSync(process.argv[2],JSON.stringify({yaml:stringify(config),dnsmasq:multiDnsmasqConfig([network]),nft:multiNftConfig([network],'out0','10.99.0.1/24')}));
}finally{store.close();}

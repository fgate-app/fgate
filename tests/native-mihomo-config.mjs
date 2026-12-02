// Isolated fixture adapter: the normal importer/config generator with TUN/DNS disabled.
import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';
import {Store} from '../server/store.js';import {buildMihomoConfig} from '../server/mihomo.js';import {defaultDnsSettings} from '../server/dns-resolvers.js';
export function nativeMihomoConfig(value,{wrapValue}={}){
 const store=new Store(':memory:');try{
  const row=store.importProfile({value});
  if(wrapValue){const gateway=store.importProfile({value:wrapValue});store.updateProfile(row.id,{gatewayId:gateway.id});}
  const configs=store.db.prepare('SELECT * FROM profile_configs').all();
  let yaml=buildMihomoConfig(defaultDnsSettings,{mixedPort:17890,dnsPort:15353,controllerPort:19090},{profiles:store.profiles(),configs,groups:[],devices:[]});
  yaml=yaml.replace('tun:\n  enable: true','tun:\n  enable: false').replace('dns:\n  enable: true','dns:\n  enable: false').replace('MATCH,DIRECT','MATCH,REJECT');
  const listener='  - '+JSON.stringify({name:'native-fixture',type:'socks',listen:'127.0.0.1',port:18080,udp:true,proxy:'p-'+row.id.slice(0,8)})+'\n';
  yaml=yaml.replace('\nlog-level:','\n'+listener+'log-level:');return yaml;
 }finally{store.close();}
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.stdout.write(nativeMihomoConfig(readFileSync(0,'utf8').trim()));

import{ipv4Network}from'../shared/network-transit.js';
import{readFile}from'node:fs/promises';import{join}from'node:path';import{replaceConfigurationFile}from'./configuration-files.js';
// Root-owned last AP/DHCP/NAT input; never a web draft. Stop intent is boot-scoped.
export class AppliedNetwork {
 constructor({stateDir,bootId}){this.file=join(stateDir,'applied-network.json');this.bootId=bootId;this.record=null;}
 async load(){try{const value=JSON.parse(await readFile(this.file,'utf8'));if(value.version!==1 || value.config!==null && (typeof value.config!=='object' || Array.isArray(value.config)) || value.stoppedBoot!==undefined && typeof value.stoppedBoot!=='string')throw Error('Invalid applied network state.');this.record=value;}catch(error){if(error.code!=='ENOENT')throw error;}}
 get stopped(){return !!this.record && this.record.stoppedBoot===this.bootId;}
 async applied(config){const record={version:1,config};if(JSON.stringify(record)!==JSON.stringify(this.record)){replaceConfigurationFile(this.file,JSON.stringify(record));this.record=record;}}
 async clear(){const record={version:1,config:null};replaceConfigurationFile(this.file,JSON.stringify(record));this.record=record;}
 async stop(){const record={version:1,...(this.record||{config:null}),stoppedBoot:this.bootId};replaceConfigurationFile(this.file,JSON.stringify(record));this.record=record;}
}

export function requireNetworkInterfaces(config,interfaces){
 const names=[config.uplink?.interface,...(config.client?.enabled!==false?[config.client?.interface]:[]),...(config.wired?.enabled?[config.wired.interface]:[]),...(config.transit?.enabled?[config.transit.interface]:[])].filter(Boolean);
 const transit=config.transit,iface=transit?.enabled&&interfaces.find(row=>row.name===transit.interface),gateway=ipv4Network(transit?.returnGateway);
 const missing=names.some(name=>!interfaces.some(row=>row.name===name));
 const waiting=transit?.enabled && gateway && !iface?.addresses?.some(value=>{const net=ipv4Network(value);return net && gateway.first>net.first && gateway.first<net.last;});
 if(missing||waiting)throw Object.assign(Error('Network interfaces are not ready.'),{code:'NETWORK_NOT_READY',retryable:true});
}

import {normalizeNetworkSetup} from './network.js';
export function setupNetworkMode(input){const network=normalizeNetworkSetup(input);return network.client.enabled!==false && network.client.type==='ap'?'wifi':network.transit.enabled?'transit':'wired';}
export function chooseSetupNetwork(mode,input,interfaces,{fresh=false,gateway=''}={}){
 const network=normalizeNetworkSetup(JSON.parse(JSON.stringify(input))),uplink=network.uplink.interface;
 if(mode==='transit'){
  if(fresh){network.client={...network.client,type:'ap',enabled:false};network.wired.enabled=false;}
  network.transit={...network.transit,enabled:true,interface:network.transit.interface || uplink,returnGateway:network.transit.returnGateway || gateway,mode:network.transit.mode || 'auto'};
 }else if(mode==='wifi'){
  const wifi=interfaces.find(row=>row.type==='wifi' && row.name!==uplink);
  if(wifi)network.client={...network.client,enabled:true,type:'ap',interface:wifi.name};
 }else if(mode==='wired'){
  const wire=interfaces.find(row=>row.type==='ethernet' && row.name!==uplink);
  if(wire){if(fresh)network.client={...network.client,enabled:false,type:'ap'};network.wired={...network.wired,enabled:true,interface:wire.name};}
 }
 return network;
}

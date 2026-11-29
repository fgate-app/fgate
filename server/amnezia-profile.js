import {decodeAmnezia,selectAmneziaContainer,normalizeXrayProfile} from './xray-profile.js';
import {parseWireGuard,parseOpenVPN} from './gateway-config.js';
const invalid=()=>new Error('Invalid Amnezia configuration.');
// Only client connection data is imported, never SSH credentials or server setup.
export function parseAmneziaProfile(value,credentials={}){
 let root=value;
 if(typeof root==='string'){
  try{root=root.startsWith('vpn://')?decodeAmnezia(root):JSON.parse(root);}catch{throw invalid();}
 }
 if(Array.isArray(root?.outbounds) && !Object.hasOwn(root,'containers'))return {engine:'xray',config:normalizeXrayProfile(root),metadata:root};
 const container=selectAmneziaContainer(root);
 const kind={'amnezia-xray':'xray','amnezia-awg':'awg','amnezia-wireguard':'wireguard','amnezia-openvpn':'openvpn'}[container.container];
 if(!kind)throw new Error('Unsupported Amnezia protocol. Export a supported client configuration.');
 if(kind==='xray')return {engine:'xray',config:normalizeXrayProfile(root),metadata:root};
 let data=container[kind]?.last_config;
 try{if(typeof data==='string')data=JSON.parse(data);}catch{throw invalid();}
 if(!data || typeof data!=='object' || Array.isArray(data) || typeof data.config!=='string')throw invalid();
 if(kind==='openvpn')return {engine:'mihomo',config:parseOpenVPN(data.config,credentials),metadata:root};
 // The JSON copy may carry fields omitted from its rendered .conf (notably AWG3).
 const config=parseWireGuard(data.config,{...data,protocol_version:data.protocol_version ?? container[kind]?.protocol_version});
 if(kind==='awg' && !config['amnezia-wg-option'])throw new Error('The AmneziaWG configuration is missing obfuscation parameters.');
 return {engine:'mihomo',config,metadata:root};
}

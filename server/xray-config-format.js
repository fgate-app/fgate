// Keep the stored/editor model stable; adapt only disposable runtime configs.
const vlessFields=['id','encryption','flow','level','email'];
const socksFields=['user','pass','level','email'];
function object(value){return value!==null && typeof value==='object' && !Array.isArray(value);}
function fields(value,allowed,protocol){
 if(!object(value) || Object.keys(value).some(key=>!allowed.includes(key)))throw Error(`Invalid or unsupported ${protocol} settings.`);
}
function legacySettings(settings,{protocol,nested,accountFields,required}){
 if(!object(settings))throw Error(`Invalid ${protocol} settings.`);
 let result;
 if(Object.hasOwn(settings,nested)){
  // Reject mixed schemas and misplaced fields instead of silently losing them.
  fields(settings,[nested],protocol);
  result=structuredClone(settings);
 }else{
  fields(settings,['address','port',...accountFields],protocol);
  const {address,port,...account}=settings;
  result={[nested]:[{address,port,...(required || Object.keys(account).length?{users:[structuredClone(account)]}:{})}]};
 }
 const peers=result[nested];
 if(!Array.isArray(peers) || peers.length!==1)throw Error(`Exactly one ${protocol} server is required.`);
 const peer=peers[0];fields(peer,['address','port','users'],protocol);
 if(typeof peer.address!=='string' || !peer.address || !Number.isInteger(peer.port) || peer.port<1 || peer.port>65535)throw Error(`Invalid ${protocol} server address or port.`);
 if(peer.users!==undefined && (!Array.isArray(peer.users) || peer.users.length>1))throw Error(`At most one ${protocol} user is supported.`);
 if(required && peer.users?.length!==1)throw Error(`Exactly one ${protocol} user is required.`);
 if(peer.users?.length)fields(peer.users[0],accountFields,protocol);
 return result;
}
export function legacyVlessSettings(settings){return legacySettings(settings,{protocol:'VLESS',nested:'vnext',accountFields:vlessFields,required:true});}
export function flatXraySettings(version){
 const match=/^v?(\d+)\.(\d+)\.(\d+)/.exec(version || '');
 if(!match)return false;
 const values=match.slice(1).map(Number),minimum=[26,12,22];
 for(let i=0;i<3;i++){if(values[i]!==minimum[i])return values[i]>minimum[i];}return true;
}
export function xrayRuntimeConfig(input,version){
 const config=structuredClone(input),flat=flatXraySettings(version);
 for(const out of config.outbounds || []){
  let settings,nested;
  if(out.protocol==='vless'){settings=legacyVlessSettings(out.settings);nested='vnext';}
  else if(out.protocol==='socks'){settings=legacySettings(out.settings,{protocol:'SOCKS',nested:'servers',accountFields:socksFields,required:false});nested='servers';}
  else continue;
  const peer=settings[nested][0];
  out.settings=flat?{address:peer.address,port:peer.port,...peer.users?.[0]}:settings;
 }
 return config;
}

// Keep the stored/editor model stable; adapt only disposable runtime configs.
export function legacyVlessSettings(settings){
 if(!settings || typeof settings!=='object' || Array.isArray(settings))throw Error('Invalid VLESS settings.');
 if(Object.hasOwn(settings,'vnext')){
  if(['address','port','id','encryption','flow'].some(key=>Object.hasOwn(settings,key)))throw Error('Ambiguous VLESS settings.');
  return structuredClone(settings);
 }
 const {address,port,...user}=settings;
 if(['multiplex','reverse','testpre','testseed','seed'].some(key=>Object.hasOwn(user,key)))throw Error('Unsupported advanced VLESS settings.');
 return {vnext:[{address,port,users:[structuredClone(user)]}]};
}
export function flatXraySettings(version){
 const match=/^v?(\d+)\.(\d+)\.(\d+)/.exec(version || '');
 if(!match)return false;
 const values=match.slice(1).map(Number),minimum=[26,12,22];
 for(let i=0;i<3;i++){if(values[i]!==minimum[i])return values[i]>minimum[i];}return true;
}
export function xrayRuntimeConfig(input,version){
 const config=structuredClone(input),flat=flatXraySettings(version);
 for(const out of config.outbounds || []){
  if(out.protocol==='vless'){
   const settings=legacyVlessSettings(out.settings),peers=settings.vnext,peer=peers?.[0];
   if(peers?.length!==1 || peer?.users?.length!==1)throw Error('Exactly one VLESS server and user are required.');
   out.settings=flat?{address:peer.address,port:peer.port,...peer.users[0]}:settings;
  }
  if(out.protocol==='socks'){
   const settings=out.settings || {};
   if(Object.hasOwn(settings,'servers')){
    if(['address','port','user','pass'].some(key=>Object.hasOwn(settings,key)))throw Error('Ambiguous SOCKS settings.');
    const peers=settings.servers,peer=peers?.[0];
    if(peers?.length!==1 || (peer?.users?.length || 0)>1)throw Error('Exactly one SOCKS server is required.');
    out.settings=flat?{address:peer.address,port:peer.port,...peer.users?.[0]}:settings;
   }else if(!flat){
    const {address,port,...user}=settings;out.settings={servers:[{address,port,...(Object.keys(user).length?{users:[user]}:{})}]};
   }
  }
 }
 return config;
}

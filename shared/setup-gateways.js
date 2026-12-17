export const setupBuiltinGateways=Object.freeze([
 {id:'builtin-direct',nameKey:'setup.connection.direct',engine:'direct'},
 {id:'builtin-dpi',nameKey:'setup.connection.dpi',engine:'zapret'},
 {id:'builtin-tor',name:'Tor',engine:'tor'},
 {id:'builtin-lantern',name:'Lantern',engine:'lantern'},
].map(Object.freeze));
export function setupGatewayId(profile){return setupBuiltinGateways.find(row=>row.engine===profile.engine && profile.builtin)?.id || profile.id;}
export function resolveSetupGateway(profiles,id){const builtin=setupBuiltinGateways.find(row=>row.id===id);return profiles.find(row=>builtin?row.builtin && row.engine===builtin.engine:row.id===id);}

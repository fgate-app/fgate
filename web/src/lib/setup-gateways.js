import {setupBuiltinGateways} from '../../../shared/setup-gateways.js';
export {setupBuiltinGateways} from '../../../shared/setup-gateways.js';
const builtins=new Map(setupBuiltinGateways.map(row=>[row.id,row]));
export function normalizeSetupGateway(row){
 if(!row || typeof row.id!=='string' || !/^[\w-]+$/.test(row.id) || typeof row.engine!=='string' || !row.engine.trim())return null;
 const builtin=builtins.get(row.id);if(builtin && row.engine!==builtin.engine)return null;
 const result={...row,...builtin};
 if(builtin?.nameKey)delete result.name;else if(builtin?.name)delete result.nameKey;
 if(result.name!==undefined && typeof result.name!=='string')delete result.name;
 if(typeof result.revision!=='string' && !Number.isFinite(result.revision))delete result.revision;
 return result;
}
export const setupGatewayRevision=row=>row?.revision ?? null;
export const setupGatewaySignature=rows=>JSON.stringify(rows.map(row=>[row.id,row.engine,setupGatewayRevision(row)]));
export const setupGatewayLabel=(row,t)=>row?.nameKey?t(row.nameKey):row?.name || t('Шлюз');
export function setupGatewayOptions(rows,t,{includeDirect=false}={}){
 const selected=new Map();if(includeDirect)selected.set(setupBuiltinGateways[0].id,setupBuiltinGateways[0]);
 for(const row of rows){const gateway=normalizeSetupGateway(row);if(gateway)selected.set(gateway.id,gateway);}
 return [...selected.values()].map(row=>({value:row.id,label:setupGatewayLabel(row,t)}));
}
// User VPN/proxy profiles take precedence over built-in access networks.
// Classify by engine so wrapped VPNs and imported subscription profiles keep
// their priority even when the presentation model omits the builtin flag.
export const isSetupVpnGateway=row=>typeof row?.engine==='string' && !['direct','zapret','tor','lantern','geph'].includes(row.engine);

export {nftablesSignature as transitFirewallSignature} from './nftables-integrity.js';
export function missingRouteTable(error){return /FIB table does not exist/.test(String(error?.stderr || error?.message));}
export function routeMatches(route,{dst,type='unicast',gateway,dev,metric=0}){
 return route.dst===dst && (type==='unreachable'?['unreachable','7',7].includes(route.type):route.type===undefined || ['unicast','1',1].includes(route.type)) && route.gateway===gateway && route.dev===dev && Number(route.metric || 0)===metric && (!gateway || route.flags?.includes('onlink'));
}

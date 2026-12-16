// Terse/stateless nft JSON excludes learned client addresses and byte counters.
// Handles are allocated by the kernel and do not describe policy.
export function transitFirewallSignature(text){
 const value=JSON.parse(text);
 const clean=value=>Array.isArray(value)?value.map(clean):value && typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!['handle','metainfo'].includes(key)).map(([key,item])=>[key,clean(item)])):value;
 return JSON.stringify((value.nftables || []).filter(row=>!row.metainfo).map(clean));
}
export function missingRouteTable(error){return /FIB table does not exist/.test(String(error?.stderr || error?.message));}
export function routeMatches(route,{dst,type='unicast',gateway,dev,metric=0}){
 return route.dst===dst && (type==='unreachable'?['unreachable','7',7].includes(route.type):route.type===undefined || ['unicast','1',1].includes(route.type)) && route.gateway===gateway && route.dev===dev && Number(route.metric || 0)===metric && (!gateway || route.flags?.includes('onlink'));
}

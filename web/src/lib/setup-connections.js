import {setupBuiltinGateways as setupConnectionDefaults,normalizeSetupGateway,setupGatewaySignature,isSetupVpnGateway} from './setup-gateways.js';
export {setupBuiltinGateways as setupConnectionDefaults} from './setup-gateways.js';
export function mergeSetupConnections(previous,incoming){
 const saved=new Map(previous.map(row=>[row.id,row]));
 const rows=[setupConnectionDefaults[0],...incoming.map(normalizeSetupGateway).filter(row=>row && row.id!=='builtin-direct')];
 return [...new Map(rows.map(row=>[row.id,row])).values()].map(row=>{
  const metadata={...row};delete metadata.enabled;
  const old=saved.get(row.id),same=old && setupGatewaySignature([old])===setupGatewaySignature([row]);
  return {...metadata,status:same?old.status || 'pending':'pending',recheckingVisible:old?.recheckingVisible===true};
 });
}
export function availableSetupConnections(rows){return rows.filter(row=>row.status==='available');}
export function setupConnectionSelection(rows,preferred){
 const available=availableSetupConnections(rows),ids=available.map(row=>row.id),direct=available.find(row=>row.engine==='direct');
 return {gateway:ids.includes(preferred)?preferred:available.find(isSetupVpnGateway)?.id || available.find(row=>row.engine!=='direct')?.id || ((!preferred || preferred===direct?.id)?direct?.id:'') || '',availableGateways:ids};
}
export function setupImportOutcome(rows,ids){
 const selected=new Set(ids),matches=rows.filter(row=>selected.has(row.id));
 return {pending:matches.some(row=>!['available','unavailable'].includes(row.status)),usable:availableSetupConnections(matches).length};
}

export function setupConnectionSummary(rows){
 if(rows.some(row=>['pending','checking'].includes(row.status)))return 'checking';
 const available=availableSetupConnections(rows);
 if(available.some(row=>!['direct','zapret'].includes(row.engine)))return 'gateways';
 return available.length?'local':'unavailable';
}
export function setupImportReceipt(rows,before,result){
 const known=new Set(rows.map(row=>row.id)),ids=[...new Set(Array.isArray(result?.gatewayIds)?result.gatewayIds.filter(id=>known.has(id)):rows.filter(row=>!before.has(row.id)).map(row=>row.id))];
 return {ids,addedCount:ids.filter(id=>!before.has(id)).length};
}

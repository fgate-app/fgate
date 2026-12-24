export const moduleOperationPrefix='FreedomGate module operation: ';
const ids=new Set(['mihomo','xray','adguard','zapret','frp']);
const stages=new Set(['checking','downloading','verifying','configuration','installing','restarting']);
export function moduleFailureEvent(value){
 if(!value || !ids.has(value.id) || !['check','update'].includes(value.operation))return null;
 return {id:value.id,operation:value.operation,stage:stages.has(value.stage)?value.stage:(value.operation==='check'?'checking':'installing'),code:value.code==='xray-legacy-vless' && value.id==='xray'?'xray-legacy-vless':'failed'};
}

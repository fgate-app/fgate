// Reuse the latest normalized per-gateway health. Never run another probe here.
export function refreshBalancedGroup(metric,profiles){
 if(!metric?.balanced)return;
 const ids=metric.memberIds || [],members=ids.map(id=>[id,profiles[id]]);
 const activeIds=members.filter(([,row])=>row?.available!==false && row?.httpStatus==='ok').map(([id])=>id);
 const failed=members.length && members.every(([,row])=>row?.available===false || ['error','timeout','disabled'].includes(row?.httpStatus));
 Object.assign(metric,{activeIds,httpStatus:activeIds.length?'ok':failed?'error':'unmeasured',ping:null,httpHistory:[],measuredAt:null});
}

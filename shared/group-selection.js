export const groupSelectionModes=['url-test','fallback','select','load-balance'];
export const groupBalanceStrategies=['round-robin','consistent-hashing','sticky-sessions'];
export function normalizeGroupSelection(value={}){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!['mode','strategy','selectedId'].includes(key)))throw Error('Invalid gateway group selection settings.');
 const {mode='url-test',strategy='consistent-hashing',selectedId=null}=value;
 if(!groupSelectionModes.includes(mode) || !groupBalanceStrategies.includes(strategy) || selectedId!==null && (typeof selectedId!=='string' || !selectedId || selectedId.length>128))throw Error('Invalid gateway group selection settings.');
 return {mode,strategy,selectedId:mode==='select'?selectedId:null};
}
// Corrupt legacy optional settings must not prevent the groups page from loading.
export function readGroupSelection(value){try{return normalizeGroupSelection(typeof value==='string'?JSON.parse(value):value ?? {});}catch{return normalizeGroupSelection();}}

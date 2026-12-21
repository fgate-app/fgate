import {unmatchedTrafficId} from '../../../shared/rule-traffic.js';
export const otherTrafficId='__other__';
export function ruleTrafficSeries(rules,hidden,name){
 const collapsed=rules.filter(rule=>hidden.has(rule.id)).map(rule=>rule.id),series=rules.filter(rule=>!hidden.has(rule.id));
 const visibleIds=new Set(series.map(rule=>rule.id));
 series.push({id:otherTrafficId,name,color:'graphite',aggregate:true});
 return {series,collapsed,visibleIds};
}
const amount=(bucket,id)=>Number.isFinite(bucket.values?.[id])?Math.max(0,bucket.values[id]):0;
export function ruleTrafficValue(bucket,id,collapsed=[],visibleIds){
 if(id!==otherTrafficId)return amount(bucket,id);
 const ids=visibleIds?Object.keys(bucket.values || {}).filter(key=>!visibleIds.has(key)): [...new Set([unmatchedTrafficId,...collapsed])];
 return ids.reduce((sum,key)=>sum+amount(bucket,key),0);
}

export const otherTrafficId='__other__';
export function ruleTrafficSeries(rules,hidden,name){
 const collapsed=rules.filter(rule=>hidden.has(rule.id)).map(rule=>rule.id),series=rules.filter(rule=>!hidden.has(rule.id));
 if(collapsed.length)series.push({id:otherTrafficId,name,color:'graphite',aggregate:true});
 return {series,collapsed};
}
const amount=(bucket,id)=>Number.isFinite(bucket.values?.[id])?Math.max(0,bucket.values[id]):0;
export function ruleTrafficValue(bucket,id,collapsed=[]){return id===otherTrafficId?collapsed.reduce((sum,id)=>sum+amount(bucket,id),0):amount(bucket,id);}

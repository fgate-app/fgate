export const trafficPeriods=['day','week','month'];
const validId=id=>typeof id==='string' && /^(groups|devices):[a-z0-9_-]{1,100}$/i.test(id);
export function normalizeTrafficPreferences(value){
 return {period:trafficPeriods.includes(value?.period)?value.period:'day',hiddenRuleIds:[...new Set((Array.isArray(value?.hiddenRuleIds)?value.hiddenRuleIds:[]).filter(validId))].slice(0,1000)};
}
export function validateTrafficPreferences(value){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!['period','hiddenRuleIds'].includes(key)) || !trafficPeriods.includes(value.period) || !Array.isArray(value.hiddenRuleIds) || value.hiddenRuleIds.length>1000 || value.hiddenRuleIds.some(id=>!validId(id)))throw Error('Invalid traffic card settings.');
 return normalizeTrafficPreferences(value);
}

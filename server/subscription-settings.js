import {isVgcLink} from '../shared/vgc-config.js';
import {subscriptionIntervals} from '../shared/subscription-intervals.js';
import {PublicError} from './public-error.js';
export function subscriptionSettings(input){
 const fail=message=>{throw Object.assign(new PublicError(message),{status:400});};
 if(!input || typeof input!=='object' || Array.isArray(input) || input.enabled!==undefined && typeof input.enabled!=='boolean')fail('Select a valid subscription update interval.');
 if(isVgcLink(input.url))fail('This VGC link contains saved configurations. Use Add config instead.');
 const name=String(input.name || '').trim(),intervalHours=Number(input.intervalHours ?? 6);
 if(!name || name.length>100)fail('Enter a subscription name up to 100 characters.');
 if(!subscriptionIntervals.includes(intervalHours))fail('Select a valid subscription update interval.');
 return {name,intervalHours,enabled:input.enabled!==false};
}

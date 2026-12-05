export const groupHealthDefaults=Object.freeze({url:'https://www.gstatic.com/generate_204',interval:60,timeout:5000,tolerance:30});
export function normalizeGroupHealth(value={}){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!Object.hasOwn(groupHealthDefaults,key)))throw Error('Invalid gateway group health settings.');
 const result={...groupHealthDefaults,...value};let url;
 try{url=new URL(result.url);}catch{throw Error('Specify an HTTP or HTTPS health check URL without credentials or a fragment.');}
 if(typeof result.url!=='string' || result.url.length>2048 || !['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash || /[\s\x00-\x1f\x7f]/.test(result.url))throw Error('Specify an HTTP or HTTPS health check URL without credentials or a fragment.');
 if(!Number.isInteger(result.interval) || result.interval<10 || result.interval>3600 || !Number.isInteger(result.timeout) || result.timeout<500 || result.timeout>30000 || result.timeout>result.interval*1000 || !Number.isInteger(result.tolerance) || result.tolerance<0 || result.tolerance>5000)throw Error('Check interval must be 10–3600 seconds, timeout 500–30000 ms and no longer than the interval, and tolerance 0–5000 ms.');
 return {...result,url:url.href};
}
export function readGroupHealth(value){try{return normalizeGroupHealth(typeof value==='string'?JSON.parse(value):value ?? {});}catch{return {...groupHealthDefaults};}}
export const customGroupHealth=value=>['url','interval','timeout'].some(key=>value[key]!==groupHealthDefaults[key]);

// Stored IP selectors work even when the device has no current lease.
export function normalizeRuleDevices(value=[],isIP){
 if(!Array.isArray(value) || value.length>256)throw Error('Enter up to 256 device IP addresses.');
 return [...new Set(value.map(ip=>{if(typeof ip!=='string' || !isIP(ip.trim()))throw Error('Enter a valid device IP address.');const text=ip.trim();return isIP(text)===6?new URL('http://['+text+']/').hostname.slice(1,-1):text;}))];
}

export const isGlobalBlock=rule=>(rule.routeId || rule.route_id)==='block' && !rule.devices?.length;

export function validateRuleDevicePolicy(devices,policy){
 if(devices.length && (policy.dnsFilters?.length || policy.dnsRules?.length))throw Error('Device-scoped rules cannot contain custom DNS filters.');
}

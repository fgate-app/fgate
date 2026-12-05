import {groupHealthDefaults} from '../shared/group-health.js';
export const gatewayHealthInterval=groupHealthDefaults.interval*1000;
export const gatewayHealthTimeout=groupHealthDefaults.timeout;
export const gatewayHealthUrls=Object.freeze([
 groupHealthDefaults.url,
 'https://cp.cloudflare.com/generate_204',
 'https://www.apple.com/library/test/success.html',
]);

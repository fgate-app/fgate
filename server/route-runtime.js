import {dnsErrorDetails} from '../shared/dns-errors.js';
import {transitConfig} from '../shared/network-transit.js';
import {listInterfaces} from './network.js';
import {isRegionalGroup,regionalPolicy} from '../shared/geography.js';
import {resolveGatewayGroups} from './gateway-groups.js';
import {readLeases} from './clients.js';

// Keep saved-vs-running fingerprints identical for DPI wrappers and encrypted
// builtin credentials as well as ordinary imported configs.
export function gatewayRouteConfigs(store,profiles=store.profiles()){
  const configs=store.db.prepare('SELECT c.profile_id,c.engine,c.config,p.dpi_bypass AS dpiBypass FROM profile_configs c JOIN profiles p ON p.id=c.profile_id').all();
  const enabled=new Set(profiles.filter(profile=>profile.enabled!==false).map(profile=>profile.id));
  for(const config of configs)if(config.engine==='geph' && enabled.has(config.profile_id))config.secret=store.gephKey(config.profile_id);
  return configs;
}

export async function applyRoutesIfReady(store, supervisor) {
  if (!supervisor || supervisor.status().state === 'unavailable') return;
  const devices = store.deviceRoutes();
  const groups = store.routeGroups();
  const profiles = store.profiles().map(profile=>supervisor.diagnosticEnabledIds?.has(profile.id)?{...profile,enabled:true,diagnosticOnly:profile.enabled===false}:supervisor.autoEnabledIds?.has(profile.id)?{...profile,enabled:true,automaticOnly:profile.enabled===false}:profile);
  const configs = gatewayRouteConfigs(store,profiles);
  const leases = [...readLeases(), ...store.staticLeases()];
  const addresses = new Map(leases.filter(lease => typeof lease.mac === 'string').map(lease => [lease.mac.toLowerCase(), lease.ip]));
  const resolvedDevices = devices.map(device => ({
    ...device,
    identifier: addresses.get(device.identifier.toLowerCase()) || device.identifier,
  }));
  const connections=resolveGatewayGroups(store,supervisor,{configs});
  const regional=connections.filter(isRegionalGroup),previous=supervisor._routes?.connectionGroups || [];
  if(supervisor.controller && supervisor.status().state==='running'){
    for(const group of regional){
      const before=previous.find(g=>g.id===group.id);
      if(before && regionalPolicy(before)!==regionalPolicy(group))await supervisor.controller('/proxies/'+encodeURIComponent('cg-'+group.id),{method:'PUT',body:{name:'REJECT'}});
    }
  }
  const network=supervisor.networkSetup ??= store.networkSettings?.();
  const previousRoutes=supervisor._routes;
  supervisor.setRoutes(resolvedDevices, groups, profiles, configs, connections, transitConfig(network,network?.transit?.enabled?listInterfaces():[]));
  const desiredRoutes=supervisor._routes;
  if (supervisor.status().state === 'running') {
    try{
    const result = await supervisor.reapply();
    if (!result?.ok) throw Object.assign(new Error(result?.error || "Failed to apply routes."),dnsErrorDetails(result));
    const currentGroups=regional.length?resolveGatewayGroups(store,supervisor):[];
    if(supervisor.controller && supervisor._routes===desiredRoutes)for(const group of regional){if(regionalPolicy(currentGroups.find(g=>g.id===group.id))!==regionalPolicy(group))continue;await supervisor.controller('/proxies/'+encodeURIComponent('cg-'+group.id),{method:'PUT',body:{name:group.enabled===false?'REJECT':`cg-${group.id}-choice`}});}
    }catch(error){if(previousRoutes && supervisor._routes===desiredRoutes)supervisor._routes=previousRoutes;throw error;}
  }
}

export function pinDeviceRoute(store, device) {
  const identifier = String(device?.identifier || '').trim().toLowerCase();
  if (!identifier) return;
  const lease = readLeases().find(client => client.mac.toLowerCase() === identifier || client.ip === identifier);
  if (!lease) return;
  try {
    // Routing can reserve a new client, but must not overwrite an existing
    // reservation or its user-assigned name with an older DHCP announcement.
    if (store.staticLease(lease.mac)) return;
    store.pinStaticLease({ mac: lease.mac, ip: lease.ip, hostname: lease.hostname });
  } catch (error) {
    console.error('FreedomGate: static lease pin failed:', error.message);
  }
}


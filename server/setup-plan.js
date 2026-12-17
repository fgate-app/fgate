import {randomBytes} from 'node:crypto';
import {validateNetworkSetup,defaultGateway} from './network.js';
import {validateDnsSettings,resolvers} from './dns-resolvers.js';
import {normalizeAdGuardSettings} from '../shared/adguard-policy.js';
import {normalizeZapretStrategy} from '../shared/zapret.js';
import {setupServices} from '../shared/setup-services.js';
import {setupGatewayId,resolveSetupGateway,setupBuiltinGateways} from '../shared/setup-gateways.js';
import {chooseSetupNetwork,setupNetworkMode} from '../shared/setup-network.js';
import {createHash} from 'node:crypto';
export function setupConfigRevision(store){return createHash('sha256').update(JSON.stringify(['settings','dns_settings','network_settings','adguard_settings','route_groups'].map(table=>store.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()))).digest('hex');}
export function setupContext(store,interfaces,{gateway}={}){
 const fresh=!store.hasNetworkSettings(),network=store.networkSettings(interfaces),wireless=interfaces.find(row=>row.type==='wifi' && row.name!==network.uplink.interface);
 if(fresh && !network.client.password)network.client.password=randomBytes(18).toString('base64url');
 const mode=fresh?'transit':setupNetworkMode(network),setup=chooseSetupNetwork(mode,network,interfaces,{fresh,gateway:gateway ?? (fresh?defaultGateway(network.uplink.interface):'')});
 const bound=new Set(store.db.prepare('SELECT domain_presets FROM route_groups').all().flatMap(row=>{try{return JSON.parse(row.domain_presets).map(value=>typeof value==='string'?value:value.id);}catch{return [];}}));
 return {existingServices:setupServices.filter(service=>bound.has(service.id)).map(row=>row.id),revision:setupConfigRevision(store),fresh,network:setup,mode,interfaces,hasWifi:!!wireless,hasEthernet:interfaces.some(row=>row.type==='ethernet'&&row.name!==network.uplink.interface),hasTransit:interfaces.some(row=>row.name===network.uplink.interface),profiles:store.profiles().filter(row=>setupBuiltinGateways.some(item=>item.engine===row.engine&&row.builtin) || row.enabled).map(row=>({...row,profileId:row.id,id:setupGatewayId(row),revision:createHash('sha256').update(JSON.stringify(store.profileSnapshot(row.id))).digest('hex')}))};
}
export function buildSetupPlan(store,input,interfaces,{dns,filteringPresets}={}){
 if(!input || !Array.isArray(input.services) || input.services.length>setupServices.length || new Set(input.services).size!==input.services.length || input.services.some(id=>!setupServices.some(row=>row.id===id)) || typeof input.blockAds!=='boolean' || typeof input.blockTrackers!=='boolean')throw Error('Invalid setup plan.');
 if(input.revision!==setupConfigRevision(store))throw Error('Settings changed. Review the setup plan again.');
 const profiles=store.profiles();
 const gateway=id=>{const profile=resolveSetupGateway(profiles,id);if(!profile)throw Error('Gateway not found.');return profile;};
 const services=input.services.map(id=>({id,profileId:gateway(input.serviceRoutes?.[id]).id,strategy:normalizeZapretStrategy(input.serviceStrategies?.[id]),warning:input.serviceWarnings?.[id]===true}));
 for(const row of services)if(row.strategy&&profiles.find(profile=>profile.id===row.profileId).engine!=='zapret')throw Error('DPI strategies require the DPI bypass gateway.');
 const other=gateway(input.otherTraffic);
 const candidate=structuredClone(input.networkSetup);if(candidate?.transit?.enabled)candidate.transit.routeId=other.id;
 const network=validateNetworkSetup(candidate,interfaces);
 const filterSettings=normalizeAdGuardSettings(store.adGuardSettings() || {});
 return {network,dns:validateDnsSettings({...store.dnsSettings(),...dns,enhancedMode:'fake-ip'}),filter:filterSettings,services,otherTraffic:other.id,filteringPresets:(filteringPresets || []).filter(row=>input[row.flag]).map(row=>({id:row.id,presetIds:row.presetIds})),blockAds:input.blockAds,blockTrackers:input.blockTrackers};
}
export function saveSetupRules(store,plan){
 const settings=store.settings(),bindings=settings.setupRules && typeof settings.setupRules==='object' && !Array.isArray(settings.setupRules)?{...settings.setupRules}:{},created=[];
 const save=(key,fields)=>{
  const existing=(bindings[key] && store.routeGroup(bindings[key])) || (fields.presetIds?.length && store.routeGroups().find(row=>!row.manualEntries.length && !row.devices?.length && !row.dnsRules?.length && !row.dnsFilters?.length && JSON.stringify(row.presetIds)===JSON.stringify(fields.presetIds)));
  const group=existing?store.updateRouteGroup(existing.id,{...fields,name:existing.name}):store.addRouteGroup(fields);bindings[key]=group.id;
  if(!existing)created.push(group.id);return group;
 };
 for(const row of plan.services){const service=setupServices.find(item=>item.id===row.id);save(row.id,{name:service.name,presetIds:service.presetIds || [service.id],entries:[],routeId:row.profileId,zapretStrategy:row.strategy});}
 for(const row of plan.filteringPresets)save(row.id,{name:row.id==='ads'?'Advertising':'Trackers',presetIds:row.presetIds,entries:[],routeId:'block'});
 for(const key of ['ads','trackers'])if(!plan.filteringPresets.some(row=>row.id===key)&&bindings[key])store.setRouteEnabled('groups',bindings[key],false);
 for(const row of [...plan.services,...plan.filteringPresets])if(bindings[row.id])store.setRouteEnabled('groups',bindings[row.id],true);
 const previous=store.routeGroups().filter(row=>row.routeId!=='block' && !created.includes(row.id));
 for(const id of created)if(store.routeGroup(id).routeId!=='block' && previous[0])store.placeRouteGroup(id,previous[0].id,'before');
 const direct=store.profiles().find(row=>row.engine==='direct');
 if(plan.otherTraffic!==direct.id || bindings.other){const group=save('other',{name:'All other traffic',entries:['regexp:.*','0.0.0.0/0','::/0'],routeId:plan.otherTraffic});const last=store.routeGroups().filter(row=>row.routeId!=='block'&&row.id!==group.id).at(-1);if(last)store.placeRouteGroup(group.id,last.id,'after');}
 for(const id of new Set([...plan.services.map(row=>row.profileId),plan.otherTraffic]))if(id!==direct.id)store.updateProfile(id,{enabled:true});
 store.db.prepare('UPDATE settings SET value=? WHERE id=1').run(JSON.stringify({...settings,setupRules:bindings}));
}
// DNS names and policy come from the existing catalog, never a second list.
export function setupDnsSettings(store,providerIds,profile){
 const entries=providerIds.map(id=>resolvers.find(row=>row.id===id)).filter(Boolean);
 if(!entries.length)throw Error('No working DNS resolver was found.');
 return {...store.dnsSettings(),enhancedMode:'fake-ip',nameservers:entries.map(row=>({url:row.protocols.doh,via:profile.engine==='direct'?'':`p-${profile.id.slice(0,8)}-grp`})),fallback:[],defaultNameservers:[...new Set(entries.flatMap(row=>row.ips || []))].slice(0,4)};
}

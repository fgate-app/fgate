import {transitConfig} from '../shared/network-transit.js';
import {clientNetworks} from '../shared/network.js';
import {NetworkError} from './network.js';
import {suspendTransit,NetworkHelperError} from './network-helper.js';
import {applyRoutesIfReady} from './route-runtime.js';

// The caller serializes this transaction with routing and other network writes.
export async function applyNetworkSettings(store,setup,{interfaces,supervisor,networkApply,backup,applyRoutes=applyRoutesIfReady,pauseTransit=suspendTransit,syncDns=async()=>{}}){
 const previous=supervisor?.networkSetup || store.networkSettings(interfaces),saved=store.networkSettingsRecord(),previousSubnets=supervisor?.lanSubnets;
 supervisor?.validateDns?.(store.dnsSettings(),{...supervisor._routes,transit:transitConfig(setup,interfaces)},{lanSubnets:clientNetworks(setup).map(network=>network.subnet)});
 const safety=setup.transit?.enabled || previous.transit?.enabled?await backup():null;
 let helperAttempted=false,capturePaused=false;
 try{
  if(previous.transit?.enabled){capturePaused=true;const paused=await pauseTransit();if(!paused?.ok)throw new NetworkHelperError(paused?.error || 'Failed to suspend transit capture.');}
  store.updateNetworkSettings(setup,interfaces);
  if(supervisor){supervisor.networkSetup=setup;supervisor.lanSubnets=clientNetworks(setup).map(network=>network.subnet);await applyRoutes(store,supervisor);}
  if(setup.transit?.enabled && supervisor?.status().state!=='running')throw new NetworkError('Start the routing engine before enabling transit.');
  // Capture is activated only after the engine has accepted the new policy.
  helperAttempted=true;
  const result=await networkApply({...setup,staticLeases:store.staticLeases()});
  if(!result.ok)throw new NetworkHelperError(result.error || 'Failed to apply network settings.');
  await syncDns();
  return {result,backupId:safety?.id};
 }catch(error){
  const failures=[];
  let settingsRecovered=true;
  try{store.restoreNetworkSettingsRecord(saved);}catch(recovery){settingsRecovered=false;failures.push(`settings: ${recovery.message}`);}
  if(supervisor){supervisor.networkSetup=previous;supervisor.lanSubnets=previousSubnets;}
  let engineRecovered=settingsRecovered;
  if(settingsRecovered)try{await applyRoutes(store,supervisor);if(previous.transit?.enabled && supervisor?.status().state!=='running')throw Error('Routing engine is unavailable.');}catch(recovery){engineRecovered=false;failures.push(`routing engine: ${recovery.message}`);}
  // A failed engine recovery must not prevent restoring AP/DHCP/firewall state.
  if(helperAttempted || capturePaused)try{const result=await networkApply({...previous,staticLeases:store.staticLeases(),...(!engineRecovered?{suspendTransit:true}:{})});if(!result.ok)throw Error(result.error || 'Failed to restore network settings.');}catch(recovery){failures.push(`network helper: ${recovery.message}`);}
  if(settingsRecovered)try{await syncDns();}catch(recovery){failures.push(`local DNS: ${recovery.message}`);}
  if(failures.length)throw new NetworkHelperError(`${error.message} Network recovery failed: ${failures.join('; ')}`);
  throw error;
 }
}

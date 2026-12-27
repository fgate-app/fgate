import {recordManagedHttpAddress} from '../scripts/install-health.mjs';
import {serviceRecovery} from './service-recovery.js';
import {prepareDomainCatalog,onDomainCatalogReady} from './domain-lists.js';
import {clientNetworks} from '../shared/network.js';
import {DailyUpdateChecks} from './daily-update-checks.js';
import {dirname,join} from 'node:path';
import {restoreStartup,runtimeStartupStages} from './startup.js';
import {Store} from './store.js';
import {MihomoSupervisor} from './mihomo.js';
import {AdGuardSupervisor} from './adguard.js';
import {FilterPolicy} from './filter-policy.js';
import {applyNetwork,applyZapret,networkStatus,stopNetwork,stopZapret} from './network-helper.js';
import {applyRoutesIfReady} from './route-runtime.js';
import {probeTarget} from './route-probe.js';
import {startSystemJournal} from './system-journal.js';

export function startRuntime(createServer) {
  const store=new Store(process.env.FREEDOMGATE_DB || '.data/freedomgate.sqlite');

  const supervisor=new MihomoSupervisor({lanSubnets:clientNetworks(store.networkSettings()).map(network=>network.subnet).filter(Boolean)});
  const filter=new AdGuardSupervisor();
  const zapretProbe=async (strategy,target,candidate)=>{
    let applied=false;
    try {
      const settings=candidate || store.zapretSettings();
      const result=await applyZapret({settings,strategy:strategy?.id||strategy});
      if(!result.ok) return {ok:false,error:result.error};
      applied=true;
      return {ok:await probeTarget(target)};
    } catch(error) {
      return {ok:false,error:error.message};
    } finally {
      if(applied) await applyZapret({settings:store.zapretSettings(),strategy:store.zapretSettings().strategy||null}).catch(()=>{});
    }
  };
  let restartRequested=false,maintenancePaused=false;const recoveries=[];
  const maintenanceRuntime={
    prepare:async()=>{await server.startup;if(process.env.FREEDOMGATE_APPLY_NETWORK_ON_START==='1')await networkStatus();},
    stop:async()=>{maintenancePaused=true;for(const job of recoveries)job.stop();await filter.stop();await supervisor.stop();},
    restart:async()=>{
      if(process.env.FREEDOMGATE_APPLY_NETWORK_ON_START==='1'){
        for(const stop of [stopZapret,()=>stopNetwork({temporary:true,forget:!store.hasNetworkSettings()})])try{await stop();}catch{console.error('FreedomGate: network cleanup before configuration restart failed.');}
      }
      restartRequested=true;process.kill(process.pid,'SIGTERM');
    }
  };
  const server=createServer(store,{supervisor,filter,zapretProbe,maintenanceRuntime});
  const dailyUpdates=new DailyUpdateChecks({path:join(process.env.FREEDOMGATE_STATE_DIR || dirname(process.env.FREEDOMGATE_DB || '.data/freedomgate.sqlite'),'update-check-schedule.json'),check:()=>server.checkUpdates(),canRun:()=>server.runtimeReady===true});
  server.once('close',()=>dailyUpdates.stop());
  const systemJournal=process.platform==='linux'?startSystemJournal(store):null;
  server.once('close',()=>systemJournal?.stop());
  const startupAbort=new AbortController();
  server.runtimeReady=false;
  for(const service of [supervisor,filter]){
    recoveries.push(serviceRecovery(service,{allowed:()=>server.runtimeReady && !maintenancePaused && !startupAbort.signal.aborted,
      run:context=>service===supervisor?supervisor.restore(store.dnsSettings(),{recovery:true,...context}):filter.ensure({recovery:true,...context})}));
  }
  const host=process.env.HOST || '127.0.0.1';
  server.listen(Number(process.env.PORT || 8787),host,()=>{
    try{recordManagedHttpAddress(server.address(),{path:join(process.env.FREEDOMGATE_STATE_DIR || dirname(process.env.FREEDOMGATE_DB || '.data/freedomgate.sqlite'),'http-binding.json')});}catch{console.error('FreedomGate: HTTP listener recording failed.');}
    console.log('FreedomGate: http://'+host+':'+server.address().port);
    const stages=runtimeStartupStages({store,supervisor,filter,accessPoints:server.accessPoints,
      networkEnabled:process.env.FREEDOMGATE_APPLY_NETWORK_ON_START==='1' && store.settings().topology==='access-point',
      applyNetwork,applyZapret,applyRoutes:applyRoutesIfReady,filterPolicy:new FilterPolicy(store,filter)});
    server.startup=Promise.resolve().then(()=>server.recoverSetup?.()).then(()=>restoreStartup(stages,{signal:startupAbort.signal,deferredRetryDelays:[15000,30000,60000],onReady:()=>{server.runtimeReady=true;}}))
      .catch(()=>{if(!startupAbort.signal.aborted)console.error('FreedomGate: runtime restore failed: startup');});
    let preparationTail=Promise.resolve();
    const applyPrepared=()=>{
      const task=preparationTail.then(async()=>{await server.startup;if(startupAbort.signal.aborted)return;await server.refreshDomainCatalog();if(startupAbort.signal.aborted)return;if(!server.runtimeReady){server.startup=restoreStartup(stages,{signal:startupAbort.signal,deferredRetryDelays:[15000,30000,60000],onReady:()=>{server.runtimeReady=true;}});await server.startup;}});
      preparationTail=task.catch(()=>{});return task;
    };
    const unsubscribe=onDomainCatalogReady(applyPrepared);server.once('close',unsubscribe);
    void prepareDomainCatalog().then(applyPrepared).catch(()=>console.error('FreedomGate: domain catalog preparation failed.'));
  });
  let stopping=false;
  for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{
    if(stopping)return;stopping=true;for(const job of recoveries)void job.close();dailyUpdates.stop();server.runtimeReady=false;startupAbort.abort();
    server.close(async()=>{
      await server.startup;
      const results=await Promise.allSettled([server.cleanup,filter.stop(),supervisor.stop()]);
      for(const result of results)if(result.status==='rejected')console.error('FreedomGate: shutdown failed:',result.reason?.code || 'cleanup');
      store.close();process.exit(restartRequested?1:0);
    });
    server.closeAllConnections();
  });

  return server;
}

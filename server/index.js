import {createTableBulk} from './table-bulk.js';
import {isSystemLocalRoute,SYSTEM_LOCAL_ERROR,SYSTEM_LOCAL_ID} from './local-dns.js';
import {DeviceStateMonitor} from './device-state-monitor.js';
import {deviceTrackingId} from '../shared/device-tracking.js';
import {isInterfaceOrigin} from './interface-origin.js';
import {SubscriptionRecovery} from './subscription-recovery.js';
import {setupServices} from '../shared/setup-services.js';
import {setupGatewayId} from '../shared/setup-gateways.js';
import {SetupManager} from './setup-manager.js';
import {SetupBootstrap} from './setup-bootstrap.js';
import {probeSetupGateway} from './setup-probes.js';
import {sectionAllowed} from '../shared/section-access.js';
import {requestAllowed} from './section-access.js';
import {RuleTrafficHistory,validateTrafficBounds,readRuleTraffic} from './rule-traffic-history.js';
import {dnsIdentityProfile} from '../shared/dns-identity.js';
import {RuleOverlapService} from './rule-overlap-service.js';
import {refreshDomainRouting} from './domain-catalog-routing.js';
import {routePresetPreparation} from './route-presets.js';
import publicApiSpec from './public-api.openapi.json' with {type:'json'};
import {ApiTokens,apiScopes} from './api-tokens.js';
import {ApiOperations,publicResult,publicRoute,publicFailure} from './public-api.js';
import {applyDnsSettings,dnsRuntimeStatus} from './dns-apply.js';
import {TRANSIT_DNS_ERROR,dnsErrorDetails} from '../shared/dns-errors.js';
import {applyNetworkSettings} from './network-apply.js';
import {suspendTransit} from './network-helper.js';
import {requiredNetworkInterfaces} from '../shared/network.js';
import {createTransitClients} from './transit-clients.js';
import {transitContains} from '../shared/network-transit.js';
import {CdnRanges} from './cdn-ranges.js';
import {compareTlsRecords,RecordActions,recordConfig,recordsEnabled} from './tls-records.js';
import {compareTlsFingerprints,FingerprintActions,fingerprintConfig,tlsFingerprintKey} from './tls-fingerprints.js';
import {RuleFaviconCache,faviconType} from './rule-favicon-cache.js';
import {faviconDomain} from '../shared/rule-favicon.js';
import {ServiceIconCache} from './service-icon-cache.js';
import {RegionalGateways} from './regional-gateways.js';
import {AutoGateway} from './auto-gateway.js';
import {gephBinary,verifyGeph} from './geph/runtime.js';
import {recoverConfigurationFiles} from './configuration-files.js';
import {TelegramNotifications} from './telegram.js';
import {observeTelegramRuntime} from './telegram-events.js';
import {inspectRestoreCloud,detachRestoreCloud} from './cloud-restore.js';
import {ConfigurationBackups,generateBackupSecret,encryptConfiguration,decryptConfiguration} from './configuration-backup.js';
import {GatewaySubscriptions} from './gateway-subscriptions.js';
import {createSubscriptionLocationProbe} from './subscription-location-probe.js';
import {createResourceFetch,downloadGateways} from './resource-fetch.js';
import {collectNetworkArchitecture} from './network-architecture.js';
import {isReleaseManagedModule} from '../shared/module-policy.js';
import {lanternBinary,verifyLantern,waitForLantern} from './lantern/runtime.js';
import {assertNoResolvedAccessPointGateway} from './gateway-recursion.js';
import {waitForTor} from './tor/runtime.js';
import {GatewayDeploymentService} from './gateway-deployments/service.js';
import {probeMtu} from './network-helper.js';
import {DiagnosticBlocklist,diagnosticBlocklistSource} from './diagnostic-blocklist.js';
import {diagnosticGatewaySession} from './diagnostic-gateway-session.js';
import {diagnoseProxyStrategies,proxySnapshotFingerprint} from './proxy-strategies.js';
import {compareProxyPaths} from './proxy-path-comparison.js';
import {gatewayWrapCandidates,gatewayChainAvailable,gatewayUsesTcpOnly,gatewayUsesLantern,gatewayInChain} from '../shared/gateway-wrap.js';
import {normalizeDiagnosticDomains} from '../shared/diagnostic-targets.js';
import {diagnoseDomains} from './domain-diagnostics.js';
import {probeEndpointRoute} from './network-helper.js';
import {probeEndpointDns} from './network-helper.js';
import {diagnosticEnvironment,diagnosticMetadata} from './diagnostic-metadata.js';
import {isLocalDiagnostic,diagnosticContext} from '../shared/diagnostic-context.js';
import {describeConnections} from './connection-presentation.js';
import {HttpError,readJsonBody,sendJson,serveInterface} from './http.js';
import {clientsView} from './clients.js';
import {summarizeSni} from './sni-diagnostics.js';
import {probeSni} from './network-helper.js';
import {compareDnsPaths} from './gateway-dns-matrix.js';
import {dnsMatrixCatalog,dnsMatrixProviders,normalizeDnsMatrixName} from './dns-matrix-catalog.js';
import {probeDnsMatrix} from './network-helper.js';
import {probeUplink} from './network-helper.js';
import {probeGatewayEndpoint} from './network-helper.js';
import {gatewayPeer,diagnoseEndpoint} from './endpoint-diagnostics.js';
import {applyRoutesIfReady,pinDeviceRoute} from './route-runtime.js';
import {isAdminHost} from './admin-host.js';
import {createBlockedJournal} from './blocked-journal.js';
import {adguardRuleOwners} from './route-entries.js';
import {createConnectionJournal} from './connection-journal.js';
import {createInterfaceTraffic} from './network-traffic.js';
import {DomainListUpdates} from './domain-list-updates.js';
import {installedModuleVersions} from './module-paths.js';
import {InlineChanges} from './inline-changes.js';
import {gatewayEditor} from './gateway-editor.js';
import {auditAction,moduleAuditDetail} from '../shared/event-log.js';
import {AccessPointService} from './access-points/service.js';
import {AccessPointError} from './access-points/model.js';
import {createClientPresenceCache,clientActivity} from './client-status.js';
import {createDashboardTraffic,connectedDeviceCount} from './dashboard.js';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMetricsCollector } from './metrics.js';
import { sshStatus } from './support.js';
import { Auth, AuthError, roles } from './auth.js';
import { bootstrapResolvers, resolvers as dnsResolvers, statusTargets, ValidationError } from './dns-resolvers.js';
import { normalizeTarget, runAutotune } from './zapret.js';
import { statusesFor } from './dns-probe.js';
import { FilterPolicy } from './filter-policy.js';
import { buildNetworkPlan, listInterfaces, NetworkError, validateNetworkSetup } from './network.js';
import { moduleCommand, applyLeases, applyNetwork, applyZapret, NetworkHelperError, networkStatus, networkRecoveryWarnings, stopNetwork, systemAction, zapretStatus, stopZapret } from './network-helper.js';
import { useBackgroundDomainCatalog,domainCatalogPreparation,createDomainPresetSearch,domainListSnapshot,restoreDomainListSnapshot,domainListsStatus, domainListDomains, updateDomainLists } from './domain-lists.js';
export const modules = [
  ['mihomo','TUN и маршрутизация'], ['xray','VLESS / REALITY'], ['outline','Shadowsocks с prefix'], ['zapret','Обход DPI'], ['adguard','Фильтрация DNS'], ['domain-lists','Пресеты доменов'], ['diagnostic-blocklist','Diagnostic domain list'], ['frp','Обратный туннель VPS'],['lantern','Lantern proxy network'],['geph','Geph proxy network']
].map(([id,description]) => ({id, description, status:'unknown'}));
const modulesLock = JSON.parse(readFileSync(new URL('../packaging/modules.lock.json', import.meta.url), 'utf8'));
const moduleVersions = Object.fromEntries(modulesLock.modules.map(module => [module.id, module.version]));
moduleVersions.lantern='—';
moduleVersions.geph=JSON.parse(readFileSync(new URL('../packaging/geph.lock.json',import.meta.url))).version;
moduleVersions.tor=JSON.parse(readFileSync(new URL('../packaging/tor.lock.json',import.meta.url),'utf8')).version;
moduleVersions.frp=JSON.parse(readFileSync(new URL('./access-points/assets.json',import.meta.url),'utf8')).version;
moduleVersions.outline = modulesLock.bundledModules?.find(module=>module.id==='outline')?.version || '—';
moduleVersions.zapret = modulesLock.sourceModules?.find(module => module.id === 'zapret2')?.commit?.slice(0, 7) || '—';
moduleVersions['domain-lists'] = modulesLock.sourceModules?.find(module => module.id === 'metacube-rules')?.commit?.slice(0, 7) || '—';
export function createServer(store, { supervisor = null, filter = null, interfaces = listInterfaces, zapretProbe = null, zapretApply = applyZapret, networkApply = applyNetwork, clientLeasesApply = applyLeases, networkSuspend = suspendTransit, networkStop = stopNetwork, domainListUpdate = updateDomainLists, accessPoints = null, gatewayDeployments = null, inlineDelay = 5000, modulesHelper = moduleCommand, networkTraffic = null, diagnosticUplink = probeUplink, diagnosticEndpoint = probeGatewayEndpoint, diagnosticEndpointDns = probeEndpointDns, diagnosticDns = probeDnsMatrix, diagnosticSni = probeSni, diagnosticStrategies = diagnoseProxyStrategies, diagnosticFingerprints = compareTlsFingerprints, diagnosticRecords = compareTlsRecords, diagnosticRoute = probeEndpointRoute, diagnosticMtu = probeMtu, diagnosticComparison = compareProxyPaths, diagnosticBlocklist = null, diagnosticListFetch = null,resourceFetch = null, diagnosticCdn = null, maintenanceRuntime = null, cloudRestoreCheck = null, subscriptionRecoveryOptions = {}, setupOptions = {}, telegramOptions = {}, iconOptions = {}, faviconOptions = {} } = {}) {
  let maintenanceBusy=false,activeWrites=0;let setupManager;const setupBootstrap=new SetupBootstrap();
  if(supervisor){supervisor.networkSetup ??= store.networkSettings();store.activeNetworkSettings=()=>supervisor.networkSetup;}
  const backups=new ConfigurationBackups(store);
  const presetSearch=createDomainPresetSearch();
  recoverConfigurationFiles(store.db,backups.stateDir);
  const root = resolve('web/dist');
  let diagnosticRunning=false;
  const fingerprintActions=new FingerprintActions(),recordActions=new RecordActions();
  const fingerprintState=id=>{
    const rows=[],seen=new Set();let snapshot=store.profileSnapshot(id);
    while(snapshot){if(seen.has(snapshot.profile.id))throw Error('Gateway chain contains a cycle.');seen.add(snapshot.profile.id);rows.push(snapshot);snapshot=snapshot.profile.gateway_id?store.profileSnapshot(snapshot.profile.gateway_id):null;}
    return tlsFingerprintKey({chain:rows,network:store.networkSettings(),dns:store.dnsSettings()});
  };
  accessPoints ||= new AccessPointService(store,{gateways:()=>downloadGateways(store,supervisor),prepare:async (hosts,users)=>{if(!supervisor || (!supervisor.remoteAccessEnabled && !hosts.length))return;supervisor.accessPointHosts=hosts;supervisor.remoteAccessUsers=users;supervisor.remoteAccessEnabled=hosts.length>0;await applyRoutesIfReady(store,supervisor);}});
  gatewayDeployments ||= new GatewayDeploymentService(store,{apply:()=>applyRoutesIfReady(store,supervisor)});
  supervisor?.setHttpHealthReporter?.(event=>{
    try{const name=(store.profiles().find(profile=>profile.id===event.profileId)?.name || '').replace(/[\x00-\x1f\x7f]/g,'').slice(0,160);store.recordEvent('system',event.failed?'SYSTEM gateway-http-failed':'SYSTEM gateway-http-restored',event.failed?503:200,`${name} (${event.profileId}) · ${event.endpoint} · ${event.reason}`);}catch{}
  });
  const auth = new Auth(store.db);
  const ruleOverlaps=new RuleOverlapService(store);

  const trafficHistory=new RuleTrafficHistory(store.db);let trafficHistoryFailed=false;
  function collectTrafficHistory(flush=false){try{trafficHistory.observe(supervisor?.routeTraffic?.());if(flush)trafficHistory.flush();trafficHistoryFailed=false;}catch{if(!trafficHistoryFailed)console.error('FreedomGate: traffic history could not be saved.');trafficHistoryFailed=true;}}
  const trafficHistoryTimer=setInterval(collectTrafficHistory,10000);trafficHistoryTimer.unref();
  const apiTokens=new ApiTokens(store.db),apiOperations=new ApiOperations(store.db);
  filter?.setSettingsResolver?.(()=>store.adGuardSettings());
  const filterPolicy = new FilterPolicy(store,filter);
  const localRouteLocked=(id,input)=>id===SYSTEM_LOCAL_ID || isSystemLocalRoute(store.localRoutes().find(row=>row.id===id)) || isSystemLocalRoute({alias:String(input?.alias || '').trim()});
  const routeChange=action=>filterPolicy.change(action,{apply:()=>applyRoutesIfReady(store,supervisor)});
  const inlineChanges=new InlineChanges(async()=>{await filterPolicy.change(()=>{});await applyRoutesIfReady(store,supervisor);},{delay:inlineDelay,onSettled:status=>apiOperations.settle(status)});
  const resourceDownload=resourceFetch || createResourceFetch({gateways:()=>downloadGateways(store,supervisor)});
  const serviceIcons=new ServiceIconCache({fetchImpl:resourceDownload,...iconOptions});
  const ruleFavicons=new RuleFaviconCache({fetchImpl:resourceDownload,...faviconOptions});
  const deviceStateMonitor=new DeviceStateMonitor({now:telegramOptions.now,...telegramOptions.deviceMonitor});
  const telegram=new TelegramNotifications(store,{fetchImpl:resourceDownload,...telegramOptions});
  const telegramTimer=setInterval(()=>{if(!maintenanceBusy)telegram.tick(async n=>{await deviceStateMonitor.tick(n,{store,supervisor,setup:clientSetup,clients:()=>localClients({includeTraffic:false})});return observeTelegramRuntime(n,{store,supervisor,filter,accessPoints,modulesHelper:async()=>{const result=await modulesHelper('status');if(result.ok)result.modules.push(domainUpdates.snapshot(),diagnosticListUpdates.snapshot(),cdnUpdates.snapshot());return result;},networkStatus:process.platform==='linux'?networkStatus:null});}).catch(()=>{});},5000);telegramTimer.unref();
  diagnosticBlocklist ||= new DiagnosticBlocklist({fetchImpl:diagnosticListFetch || resourceDownload});
  const gatewaySubscriptions=new GatewaySubscriptions(store,{now:subscriptionRecoveryOptions.now || Date.now,fetchImpl:resourceDownload,probeLocation:createSubscriptionLocationProbe({egressFor:()=>{const direct=store.profiles().find(p=>p.engine==='direct'),endpoint=direct && supervisor?.locationEndpoints?.get(direct.id);return endpoint?{port:endpoint.port,username:'fg-geo',password:endpoint.secret}:null;}}),knownLocation:id=>{const profile=store.profiles().find(p=>p.id===id),value=profile && supervisor?.gatewayLocations?.get(profile);return value?.status==='ok'?{countryCode:value.countryCode}:null;},serialize:action=>inlineChanges.enqueue(action),apply:()=>applyRoutesIfReady(store,supervisor),validate:snapshot=>assertNoResolvedAccessPointGateway([snapshot],()=>accessPoints.repository.all())});
  const tableBulk=createTableBulk({store,applyClientLeases:clientLeasesApply,subscriptions:gatewaySubscriptions,filterPolicy,serialize:action=>inlineChanges.enqueue(action),apply:()=>applyRoutesIfReady(store,supervisor),validateGateways:snapshots=>assertNoResolvedAccessPointGateway(snapshots,()=>accessPoints.repository.all()),verifyGateway:engine=>{if(engine==='geph')verifyGeph(gephBinary());if(engine==='lantern')verifyLantern(lanternBinary());}});
  const canCheckGateways=()=>!maintenanceBusy && !diagnosticRunning && !['pending','applying'].includes(inlineChanges.status().state);
  const automaticGateways=new AutoGateway(store,supervisor,{serialize:action=>inlineChanges.enqueue(action),canRun:canCheckGateways});
  const regionalGateways=new RegionalGateways(store,supervisor,{serialize:action=>inlineChanges.enqueue(action),canRun:canCheckGateways});
  const regionTimer=setInterval(()=>regionalGateways.tick(),5000);regionTimer.unref();
  const autoTimer=setInterval(()=>automaticGateways.tick(),5000);autoTimer.unref();
  const subscriptionRecovery=new SubscriptionRecovery(store,gatewaySubscriptions,supervisor,{...subscriptionRecoveryOptions,stateDir:backups.stateDir,canRun:()=>canCheckGateways() && server.runtimeReady!==false && !activeWrites});
  let subscriptionTask=null;
  const tickSubscriptions=()=>{if(subscriptionTask)return subscriptionTask;subscriptionTask=(async()=>{if(!canCheckGateways() || activeWrites)return;await subscriptionRecovery.tick();if(canCheckGateways() && !activeWrites)await gatewaySubscriptions.tick();})().catch(()=>{}).finally(()=>{subscriptionTask=null;});return subscriptionTask;};
  const subscriptionTimer=setInterval(tickSubscriptions,60000);subscriptionTimer.unref();
  const transitClients=createTransitClients();
  const readClientPresence=createClientPresenceCache();
  function clientSetup(){
    const setup=supervisor?.networkSetup || store.networkSettings();
    return {...setup,...(supervisor?._routes?.transit?{transit:supervisor._routes.transit}:{})};
  }
  async function localClients({includeTraffic=true}={}){
    const setup=clientSetup(),presence=await readClientPresence(setup);
    const tracking=store.deviceTracking(),tracked=new Set(tracking.map(row=>row.id));
    return transitClients(setup,clientActivity(clientsView(store),presence,includeTraffic?supervisor?.routeTraffic?.():null),supervisor?.architecturePaths?.(),store.transitClientNames(),tracking.filter(row=>row.kind==='transit').map(row=>row.identifier)).map(client=>({...client,trackState:tracked.has(deviceTrackingId(client))}));
  }
  supervisor?.setClientResolver?.(()=>clientsView(store));
  const collectMetrics=createMetricsCollector();
  const collectNetworkTraffic=networkTraffic || createInterfaceTraffic();
  const collectDashboardTraffic=createDashboardTraffic(path=>{if(supervisor?.status().state!=='running' || !supervisor.controller)throw Error('Unavailable');return supervisor.controller(path);},{profiles:()=>store.profiles()});

  const connectionJournal=createConnectionJournal((path,options)=>{
    if(supervisor?.status().state!=='running' || !supervisor.controller)throw Error('Engine unavailable');
    return supervisor.controller(path,options);
  });
  accessPoints.connections=()=>connectionJournal.snapshot();
  const blockedJournal=createBlockedJournal({
    watchLogs:supervisor?.watchLogs?supervisor.watchLogs.bind(supervisor):null,
    rules:()=>supervisor?.blockedRouteRules?.() || [],
    dns:async()=>{
      if(!filter?.blockedQueries)return {data:[]};
      const data=await filter.blockedQueries(),groups=store.routeGroups().filter(group=>group.enabled!==false);
      const managed=new Set(store.filterRuleState().managed);
      const routeRules=adguardRuleOwners(groups,managed);
      return {...data,routeRules};
    }
  });
  const blockedTimer=setInterval(()=>blockedJournal.poll(),5000);blockedTimer.unref();
  blockedJournal.poll();
  const journalTimer=supervisor?setInterval(()=>connectionJournal.poll(),1000):null;
  journalTimer?.unref();
  if(supervisor)connectionJournal.poll();

  let domainRefresh;
  const refreshDomainLists=options=>{
    if(domainRefresh)return domainRefresh;
    let snapshot;
    domainRefresh=routeChange(async()=>{
      snapshot=domainListSnapshot();
      const result=await domainListUpdate({fetchImpl:resourceDownload,...options});store.refreshDomainPresets();return result;
    }).catch(error=>{if(snapshot!==undefined)restoreDomainListSnapshot(snapshot);throw error;}).finally(()=>{domainRefresh=null;});
    return domainRefresh;
  };
  const domainUpdates=new DomainListUpdates({current:()=>{const value=domainListsStatus();return value.loaded && !value.partial && value.repository==='MetaCubeX/meta-rules-dat'?value.ref:null;},fetchImpl:resourceDownload,details:()=>{const value=domainListsStatus();return {loaded:value.loaded,updatedAt:value.updatedAt,presetCount:value.presets.length};},update:(ref,progress)=>refreshDomainLists({ref,...progress})});
  const diagnosticListUpdates=new DomainListUpdates({id:diagnosticBlocklistSource.id,repository:diagnosticBlocklistSource.repository,current:()=>diagnosticBlocklist.status().ref,details:()=>diagnosticBlocklist.status(),update:(ref,progress)=>diagnosticBlocklist.update(ref,progress),fetchImpl:diagnosticListFetch || resourceDownload});
  const cdnRanges=diagnosticCdn || new CdnRanges({directory:resolve(backups.stateDir,'cdn-ranges'),fetchImpl:resourceDownload});
  const cdnUpdates=new DomainListUpdates({id:'cdn-ranges',needsRefresh:()=>{const value=cdnRanges.snapshot().metadata;return value.stale || value.cacheState!=='current';},current:()=>cdnRanges.snapshot().metadata.sha256,details:()=>cdnRanges.snapshot().metadata,check:async()=>(await cdnRanges.inspect()).sha256,update:(version,progress)=>cdnRanges.update({expected:version,...progress})});
  const updateChecksAvailable=()=>!maintenanceBusy && !diagnosticRunning && !domainUpdates.task && !diagnosticListUpdates.task && !cdnUpdates.task && !domainRefresh;
  const checkUpdates=async(scope)=>{
    const result=scope==='libraries'?{ok:true,accepted:true}:await modulesHelper('check',undefined,undefined,downloadGateways(store,supervisor));
    if(!result.ok || scope==='modules')return result;
    if(!domainUpdates.task)domainUpdates.start('check');
    if(!diagnosticListUpdates.task)diagnosticListUpdates.start('check');
    if(!cdnUpdates.task)cdnUpdates.start('check');
    return result;
  };

  setupManager=new SetupManager({store,supervisor,filter,filterPolicy,interfaces,backups,networkApply,networkStop,networkSuspend,zapretApply,zapretStatus,stopZapret,
    onState:pending=>{maintenanceBusy=pending;},
    verify:async plan=>{
      if(!plan)return false;
      const dns=await filter.queryDns(filter.listenPort,'example.com');if(dns?.rcode!==0)return false;
      const checks=[...plan.services.filter(row=>!row.warning).map(row=>({...row,domains:[setupServices.find(service=>service.id===row.id).domains[0]]})),{profileId:plan.otherTraffic,domains:['www.gstatic.com']}];
      for(const row of checks){const profile=store.profiles().find(item=>item.id===row.profileId),report=await probeSetupGateway(store,supervisor,{gatewayId:setupGatewayId(profile),domains:row.domains,strategy:row.strategy});if(!report.targetReports.length || !report.targetReports.every(target=>target.path.engineVerified && target.attempts.length && target.attempts.every(attempt=>attempt.outcome==='ok')))return false;}
      return true;
    },...setupOptions});
  if(setupManager.pending)maintenanceBusy=true;
  const server=http.createServer(async (req,res) => {
    let actor=null, eventDetail,eventMetadata,countedWrite=false,publicUser=null,bootstrapRestore=false,bootstrapLocked=false,publicAuditPath='/api/unknown';
    const publicRequest=req.url==='/api/v1' || req.url.startsWith('/api/v1/') || req.url.startsWith('/api/v1?');
    const send = (status,data) => {
      if(['POST','PUT','DELETE'].includes(req.method) && req.url.startsWith('/api/')) {
        const action=auditAction(req.method,publicRequest?publicAuditPath:req.url,eventDetail);
        try{store.recordEvent(actor,action,status,data?.code===TRANSIT_DNS_ERROR?JSON.stringify({code:data.code,...data.parameters}):eventMetadata);}catch{}
      }
      if(publicRequest){
        if(status>=400)data=publicFailure(status);
        else {const operation=publicUser && !['GET','HEAD'].includes(req.method)?apiOperations.create(publicUser.tokenId,data?.apply):undefined;data={data:publicResult(publicAuditPath,data),...(operation?{operation}:{})};}
      }
      sendJson(res,status,data);
    };
    try {
      if (!isAdminHost(req.headers.host)) return send(403,{error:"Only local access is allowed."});
      if (!isInterfaceOrigin(req.headers.origin,req.headers.host)) return send(403,{error:"Invalid request origin."});
      const url = new URL(req.url,'http://localhost');
      let publicTarget=null;
      if(publicRequest){
        publicUser=apiTokens.authenticate(req.headers.authorization);
        if(!publicUser){res.setHeader('WWW-Authenticate','Bearer');return send(401,{});}
        actor=publicUser.username;
        if(url.search)return send(400,{});
        const path=url.pathname.slice('/api/v1'.length);
        if(req.method==='GET' && path==='/openapi.json')return publicUser.scopes.includes('read')?send(200,publicApiSpec):send(403,{});
        if(req.method==='GET' && /^\/operations\/[\w-]+$/.test(path)){const operation=apiOperations.get(publicUser.tokenId,path.split('/').pop(),inlineChanges.status());return operation?send(200,operation):send(404,{});}
        publicTarget=publicRoute(req.method,path);
        if(!publicTarget)return send(404,{});
        publicAuditPath=publicTarget.path;
        if(!publicUser.scopes.includes(publicTarget.scope))return send(403,{});
        url.pathname=publicTarget.path;
      }
      if(req.method==='POST' && ['/api/auth/restore/preview','/api/auth/restore/apply'].includes(url.pathname)){
        if(!auth.needsSetup() || !setupBootstrap.valid(req))return send(401,{error:'Initial setup authorization is required.'});
        bootstrapRestore=true;url.pathname=url.pathname.endsWith('/preview')?'/api/configuration/preview':'/api/configuration/restore';
      }
      const key = req.method+' '+url.pathname;
      const token = /(?:^|; )fg_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
      const session=publicUser || auth.session(token);
      actor=session?.username || null;
      if(url.pathname.startsWith('/api/configuration') && !bootstrapRestore && session?.role!=='admin')return send(session?403:401,{error:session?'Insufficient permissions.':'Please sign in.'});
      if(maintenanceBusy && !['POST /api/setup/apply','POST /api/setup/confirm','POST /api/setup/rollback'].includes(key) && (server.maintenancePending || !['GET','HEAD'].includes(req.method)))return send(503,{error:'System maintenance is in progress.'});
      const anonymousRequest=['GET /api/health','GET /api/auth/session','POST /api/auth/setup','POST /api/auth/login'].includes(key);
      if(url.pathname.startsWith('/api/') && !bootstrapRestore && !anonymousRequest) {
        if(!session) return send(401,{error:"Please sign in."});
        if(!requestAllowed(session,url.pathname,req.method))return send(403,{error:'Insufficient permissions.'});
        if(!['GET','HEAD'].includes(req.method)) {
          if(!publicUser && req.headers['x-csrf-token']!==session.csrf) return send(403,{error:"Invalid security token. Refresh the page."});
          let permission='settings:write';
          if((url.pathname.startsWith('/api/gateway-subscriptions') || url.pathname.startsWith('/api/profiles') || url.pathname.startsWith('/api/connection-groups') || url.pathname.startsWith('/api/connection-journal'))) permission='profiles:write';
          if(url.pathname.startsWith('/api/users')) permission='users:write';
          if(!url.pathname.startsWith('/api/auth/') && !roles[session.role].includes(permission)) return send(403,{error:"Insufficient permissions."});
        }
      }
      if(key==='POST /api/auth/setup' && !auth.needsSetup())return send(409,{error:'An administrator has already been created.'});
      const body=await readJsonBody(req);
      const cookie=(value,age)=>res.setHeader('Set-Cookie',`fg_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.FREEDOMGATE_SECURE_COOKIE==='1'?'; Secure':''}`);
      if(key==='GET /api/health'){const engine=supervisor?.status(),dns=filter?.status();return send(200,{ready:server.runtimeReady!==false && engine?.state!=='error' && engine?.xray?.state!=='error' && dns?.state!=='error'});}
      if(key==='GET /api/auth/session') return send(200,{setupRequired:auth.needsSetup(),setupPending:store.settings().setupPending===true,user:session?{id:session.id,username:session.username,role:session.role,isOwner:session.isOwner,sectionAccess:session.sectionAccess}:null,csrf:session?.csrf || (auth.needsSetup()?setupBootstrap.issue(req,res):null),permissions:session?roles[session.role]:[]});
      if(['POST /api/auth/setup','POST /api/auth/login'].includes(key)) {
        if(!req.headers['content-type']?.startsWith('application/json')) return send(415,{error:"The request must use application/json."});
        if(key==='POST /api/auth/setup'){
          if(setupBootstrap.busy)return send(409,{error:'Initial setup is already running.'});
          setupBootstrap.busy=true;
          try{await auth.create(body,true);store.db.prepare('UPDATE settings SET value=? WHERE id=1').run(JSON.stringify({...store.settings(),setupPending:body.startWizard===true}));}finally{setupBootstrap.busy=false;}
        }
        const result=await auth.login(body.username,body.password,req.socket.remoteAddress);
        actor=result.user.username;
        cookie(result.token,8*3600);
        return send(200,{user:result.user,csrf:result.csrf,permissions:roles[result.user.role]});
      }
      if(key==='GET /api/auth/dashboard-preferences')return send(200,auth.dashboardPreferences(session.id));
      if(key==='PUT /api/auth/dashboard-preferences')return send(200,auth.saveDashboardPreferences(session.id,body));
      if(key==='GET /api/auth/tokens')return send(200,{tokens:apiTokens.list(session),scopes:apiScopes(session.role)});
      if(key==='POST /api/auth/tokens')return send(201,apiTokens.create(session,body));
      if(req.method==='DELETE' && /^\/api\/auth\/tokens\/[\w-]+$/.test(url.pathname))return send(apiTokens.revoke(session,url.pathname.split('/').pop())?200:404,{ok:true});
      if(url.pathname.startsWith('/api/')){
        if(!['GET','HEAD'].includes(req.method)){activeWrites++;countedWrite=true;}
      }
      if(url.pathname.startsWith('/api/telegram')){
        if(session?.role!=='admin')return send(403,{error:'Insufficient permissions.'});
        if(key==='GET /api/telegram')return send(200,telegram.status());
        if(key==='PUT /api/telegram')return send(200,telegram.configure(body));
        if(key==='POST /api/telegram/chats'){const controller=new AbortController(),abort=()=>controller.abort();res.once('close',abort);try{return send(200,await telegram.chats(body,controller.signal));}finally{res.removeListener('close',abort);}}
        if(key==='POST /api/telegram/test')return send(200,await telegram.test());
      }
      if(url.pathname.startsWith('/api/setup')){
        if(session?.role!=='admin' || !['settings','gateways','rules'].every(section=>sectionAllowed(session,section,'edit')))return send(403,{error:'Insufficient permissions.'});
        if(key==='GET /api/setup/context')return send(200,{...setupManager.context(),runtimeReady:server.runtimeReady!==false});
        if(key==='GET /api/setup/status')return send(200,setupManager.status());
        if(key==='POST /api/setup/skip'){store.db.prepare('UPDATE settings SET value=? WHERE id=1').run(JSON.stringify({...store.settings(),setupPending:false}));return send(200,{ok:true});}
        if(activeWrites!==1 || diagnosticRunning || accessPoints.jobs?.size || gatewayDeployments.jobs?.size || gatewaySubscriptions.tasks.size || domainRefresh)return send(409,{error:'Wait for other operations to finish.'});
        if(key==='POST /api/setup/confirm')return send(200,await inlineChanges.enqueue(()=>setupManager.confirm(body.id,body.confirmation)));
        if(key==='POST /api/setup/rollback')return send(200,await inlineChanges.enqueue(()=>setupManager.rollback()));
        if(key==='POST /api/setup/apply'){maintenanceBusy=true;try{return send(200,await inlineChanges.enqueue(()=>setupManager.apply(body.id)));}finally{maintenanceBusy=setupManager.pending;}}
        if(['POST /api/setup/probe','POST /api/setup/prepare'].includes(key)){
          const controller=new AbortController(),abort=()=>controller.abort();res.once('close',abort);diagnosticRunning=true;
          try{return send(200,key.endsWith('/probe')?await (setupOptions.probe || probeSetupGateway)(store,supervisor,body,{signal:controller.signal}):await setupManager.prepare(body,{signal:controller.signal}));}
          finally{res.removeListener('close',abort);diagnosticRunning=false;}
        }
        return send(404,{error:'API method not found.'});
      }
      if(url.pathname.startsWith('/api/configuration')){
        if(bootstrapRestore){if(!auth.needsSetup())return send(401,{error:'Initial setup authorization is required.'});if(setupBootstrap.busy)return send(409,{error:'Initial setup is already running.'});if(body.backupId) return send(400,{error:'A configuration file is required.'});setupBootstrap.busy=true;bootstrapLocked=true;}

        if(!bootstrapRestore && session?.role!=='admin')return send(403,{error:'Insufficient permissions.'});
        const parts=url.pathname.split('/').slice(3),id=parts[1];
        if(key==='GET /api/configuration/backups')return send(200,backups.list());
        if(req.method==='DELETE' && parts[0]==='backups' && parts.length===2){backups.remove(id);return send(200,{ok:true});}
        if(activeWrites!==1 || diagnosticRunning || accessPoints.jobs?.size || gatewayDeployments.jobs?.size || gatewaySubscriptions.tasks.size || domainRefresh)return send(409,{error:'Wait for other operations to finish.'});
        maintenanceBusy=true;
        try{
          if(key==='POST /api/configuration/secret')return send(200,{secret:generateBackupSecret()});
          if(key==='POST /api/configuration/export')return send(200,{file:await encryptConfiguration(backups.capture(),body.secret)});
          if(key==='POST /api/configuration/backups')return send(201,await backups.create());
          if(req.method==='POST' && parts[0]==='backups' && parts[2]==='export' && parts.length===3)return send(200,{file:await encryptConfiguration(await backups.read(id),body.secret)});
          const preview=key==='POST /api/configuration/preview';
          if(preview){
            const snapshot=body.backupId?await backups.read(body.backupId):backups.validate(await decryptConfiguration(body.file,body.secret));
            const network=snapshot.tables.network_settings[0]?JSON.parse(snapshot.tables.network_settings[0].value):null;
            const available=new Set(interfaces().map(row=>row.name));
            const required=requiredNetworkInterfaces(network);
            const cloudAccess=await inspectRestoreCloud(snapshot,{accessPoints,gateways:downloadGateways(store,supervisor),...(cloudRestoreCheck?{check:cloudRestoreCheck}:{})});
            return send(200,{cloudAccess,createdAt:snapshot.createdAt,gateways:snapshot.tables.profiles.length,rules:snapshot.tables.route_groups.length,users:snapshot.tables.users.length,network:!!network,missingInterfaces:required.filter(name=>!available.has(name))});
          }
          const factory=key==='POST /api/configuration/reset';
          const restore=key==='POST /api/configuration/restore' || (req.method==='POST' && parts[0]==='backups' && parts[2]==='restore' && parts.length===3);
          if(!factory&&!restore)return send(404,{error:'API method not found.'});
          if(body.confirm!==true)return send(400,{error:'Confirm configuration replacement.'});
          if(!maintenanceRuntime)return send(503,{error:'Configuration replacement is unavailable in this runtime.'});
          let snapshot=factory?backups.factory():key==='POST /api/configuration/restore'?backups.validate(await decryptConfiguration(body.file,body.secret)):await backups.read(id);
          if(!factory){
            if(body.restoreNetwork===false){Object.assign(snapshot.tables,backups.networkSnapshot());}
            else if(snapshot.tables.network_settings[0]){
              try{validateNetworkSetup(JSON.parse(snapshot.tables.network_settings[0].value),interfaces());}catch{throw new HttpError(400,'The saved network settings do not match this device. Restore without network settings and configure the network separately.');}
            }
          }
          const cloudAccess=factory?null:await inspectRestoreCloud(snapshot,{accessPoints,gateways:downloadGateways(store,supervisor),...(cloudRestoreCheck?{check:cloudRestoreCheck}:{})});
          if(cloudAccess?.reset && body.acknowledgeCloudReset!==true)return send(409,{error:'Cloud access must be reset before restoring this configuration.',cloudAccess});
          if(cloudAccess)snapshot=detachRestoreCloud(snapshot,cloudAccess);
          await maintenanceRuntime.prepare();
          // Serialize with deferred routing writes before capturing the safety copy.
          await inlineChanges.enqueue(()=>{});
          const safety=await backups.create();
          await inlineChanges.close();
          try{
            await Promise.all([automaticGateways.close(),regionalGateways.close(),subscriptionRecovery.close(),gatewaySubscriptions.close(),accessPoints.close(),gatewayDeployments.close()]);
            await maintenanceRuntime.stop();
            telegram.cancel();
            backups.apply(snapshot);
            await setupManager.configurationReplaced(factory);
            send(200,{ok:true,restarting:true,backup:safety.id,cloudAccess});
          }finally{
            server.runtimeReady=false;server.maintenancePending=true;
            setTimeout(()=>maintenanceRuntime.restart().catch(()=>console.error('FreedomGate: configuration restart failed.')),250).unref();
          }
          return;
        }finally{if(!server.maintenancePending)maintenanceBusy=false;}
      }
      if(url.pathname.startsWith('/api/gateway-deployments')){
        if(session?.role!=='admin')return send(403,{error:'Insufficient permissions.'});
        res.setHeader('Cache-Control','no-store');
        const parts=url.pathname.split('/').slice(3),id=parts[0];
        if(!id && req.method==='GET')return send(200,gatewayDeployments.list());
        if(!id && req.method==='POST')return send(202,gatewayDeployments.create(body));
        if(id==='inspect' && req.method==='POST')return send(200,await gatewayDeployments.inspect(body));
        if(id && parts[1]==='key' && req.method==='GET')return send(200,gatewayDeployments.key(id));
        if(id && parts.length===1 && req.method==='GET')return send(200,gatewayDeployments.get(id));
        if(id && parts[1]==='retry' && req.method==='POST')return send(202,gatewayDeployments.retry(id,body));
        return send(404,{error:'API method not found.'});
      }
      if(url.pathname.startsWith('/api/access-points')){
        if(session?.role!=='admin')return send(403,{error:"Insufficient permissions."});
        const parts=url.pathname.split('/').slice(3),id=parts[0];
        if(!id && req.method==='GET')return send(200,await accessPoints.list());
        if(!id && req.method==='POST')return send(201,accessPoints.create(body));
        if(id==='inspect' && req.method==='POST')return send(200,await accessPoints.inspectHost(body));
        if(id && req.method==='PUT' && parts[1]==='cloud')return send(200,await accessPoints.configureCloud(id,body));
        if(id && req.method==='PUT' && parts[1]==='credentials')return send(200,accessPoints.updateCredentials(id,body));
        if(id && req.method==='POST' && parts[1]==='install')return send(202,accessPoints.installServer(id));
        if(id && req.method==='PUT' && parts.length===1)return send(200,await accessPoints.setEnabled(id,body.enabled===true));
        if(id && req.method==='DELETE' && parts.length===1)return send(200,await accessPoints.remove(id));
        if(id && parts[1]==='clients'){
          if(parts.length===2 && req.method==='PUT')return send(200,await accessPoints.saveClients(id,body));
          if(parts.length===2 && req.method==='POST')return send(201,await accessPoints.addClient(id,body));
          if(parts.length===4 && parts[3]==='config' && req.method==='GET')return send(200,accessPoints.exportClient(id,parts[2]));
          if(parts.length===3 && ['PUT','DELETE'].includes(req.method))return send(200,await accessPoints.changeClient(id,parts[2],body,{remove:req.method==='DELETE'}));
        }
        return send(404,{error:"API method not found."});
      }
      if(key==='POST /api/auth/logout') { auth.logout(token);cookie('',0);return send(200,{ok:true}); }
      if(key==='PUT /api/auth/password') {await auth.changePassword(session.id,body);cookie('',0);return send(200,{ok:true});}
      if(url.pathname.startsWith('/api/users') && req.method!=='GET' && !roles[session?.role]?.includes('users:write')) return send(403,{error:"Insufficient permissions."});
      if(key==='GET /api/users') return send(200,roles[session.role].includes('users:write') && sectionAllowed(session,'settings','edit')?auth.users():auth.users().filter(user=>user.id===session.id));
      if(req.method==='GET' && /^\/api\/users\/[a-f0-9]{32}$/.test(url.pathname)){if(session.role!=='admin'||!sectionAllowed(session,'settings','edit'))return send(403,{error:'Insufficient permissions.'});const user=auth.users().find(row=>row.id===url.pathname.split('/').pop());return user?send(200,user):send(404,{error:'User not found.'});}
      if(key==='POST /api/users') return send(201,await auth.create(body));
      if(req.method==='PUT' && /^\/api\/users\/[a-f0-9]{32}$/.test(url.pathname)) return send(200,auth.update(url.pathname.split('/').pop(),body));
      if(req.method==='PUT' && /^\/api\/users\/[a-f0-9]{32}\/password$/.test(url.pathname)) { await auth.setPassword(url.pathname.split('/')[3],body); return send(200,{ok:true}); }
      if(['/api/logs','/api/support/ssh'].includes(url.pathname) && session?.role!=='admin')return send(403,{error:"Insufficient permissions."});
      if(key==='GET /api/logs')return send(200,store.events());
      if(key==='GET /api/support/ssh')return send(200,await sshStatus());
      if(key==='GET /api/dashboard/rule-traffic'){
        let bounds;try{bounds=validateTrafficBounds(url.searchParams.get('bounds'));}catch(error){return send(400,{error:error.message});}
        return send(200,readRuleTraffic(store.db,trafficHistory,bounds));
      }
      if(key==='GET /api/dashboard/architecture'){
        return send(200,await collectNetworkArchitecture({store,supervisor,filter,interfaces,connectionGroups:()=>automaticGateways.groups(),networkTraffic:collectNetworkTraffic,
          clients:()=>localClients(),
          remoteClients:async()=>{await connectionJournal.poll();return accessPoints.remoteClients();},frp:()=>accessPoints.moduleState?.(),zapret:()=>zapretStatus(),versions:installedModuleVersions(moduleVersions),
          describePaths:rows=>accessPoints.describe(rows)
        }));
      }
      if(key==='GET /api/dashboard'){
        const [host,traffic,devices,adguard,points]=await Promise.all([
          collectMetrics(),
          collectDashboardTraffic(),
          connectedDeviceCount(clientSetup(),{clients:clientsView(store),observations:supervisor?.architecturePaths?.()}),
          filter?.statistics?.() ?? {available:false,samples:[]},
          accessPoints.list()
        ]);
        return send(200,{
          ...host,traffic,adguard,
          counts:{
            gateways:store.profiles().length,
            devices,
            accessPoints:points.filter(point=>point.state==='active').length
          }
        });
      }
      if(url.pathname==='/api/modules' && ['GET','POST'].includes(req.method)){
        if(req.method==='POST' && session.role!=='admin')return send(403,{error:"Insufficient permissions."});
        if(req.method==='POST' && !['check','update'].includes(body.op))return send(400,{error:"Unknown update operation."});
        if(req.method==='POST' && body.scope!==undefined && (body.op!=='check' || body.id!==undefined || !['modules','libraries'].includes(body.scope)))return send(400,{error:'Invalid update check scope.'});
        if(req.method==='POST')eventMetadata=moduleAuditDetail(body);
        if(req.method==='POST' && body.id!=='system' && isReleaseManagedModule(body.id))return send(400,{error:'This module is updated with the application.'});
        if(req.method==='POST' && body.id==='cdn-ranges'){try{const result=cdnUpdates.start(body.op,body.version);if(body.op==='update')telegram.beginUpdate(body.id);return send(202,result);}catch(error){return send(error.status || 400,{error:error.message});}}
        if(req.method==='POST' && body.id==='diagnostic-blocklist'){try{const result=diagnosticListUpdates.start(body.op,body.version);if(body.op==='update')telegram.beginUpdate(body.id);return send(202,result);}catch(error){return send(error.status || 400,{error:error.message});}}
        if(req.method==='POST' && body.id==='domain-lists'){try{const result=domainUpdates.start(body.op,body.version);if(body.op==='update')telegram.beginUpdate(body.id);return send(202,result);}catch(error){return send(error.status || 400,{error:error.message});}}
        const result=req.method==='POST' && body.op==='check' && !body.id?await checkUpdates(body.scope):await modulesHelper(req.method==='GET'?'status':body.op,body.id,body.version,req.method==='POST'?downloadGateways(store,supervisor):[],body.channel);
        if(!result.ok)return send(result.status || 502,{error:result.error});
        if(req.method==='POST' && body.op==='update')telegram.beginUpdate(body.id);
        if(req.method==='GET'){
          for(const module of result.modules)if(module.id==='frp')module.runtimeState=await accessPoints.moduleState?.() || 'unknown';
          result.modules.push(domainUpdates.snapshot(),diagnosticListUpdates.snapshot(),cdnUpdates.snapshot());
        }
        return send(req.method==='POST'?202:200,result);
      }
      if(key==='GET /api/system') return send(200,{...await collectMetrics(),modules,moduleVersions:installedModuleVersions(moduleVersions)});
      if(key==='GET /api/section-context'){
        // References for route/client selectors, not connection credentials or configuration.
        const references=['architecture','rules','connections','settings'].some(id=>sectionAllowed(session,id));
        return send(200,references?{
          profiles:store.profiles().map(({id,name,protocol,engine,enabled,builtin})=>({id,name,protocol,engine,enabled,builtin})),
          groups:automaticGateways.groups().map(({id,name,enabled,members,resolvedMembers,kind,builtin})=>({id,name,enabled,members,resolvedMembers,kind,builtin})),
          clients:sectionAllowed(session,'rules')||sectionAllowed(session,'connections')?(await localClients({includeTraffic:false})).map(({id,name,hostname,ip,mac,staticIp,online})=>({id,name,hostname,ip,mac,staticIp,online})):[],
          accessPoints:[]
        }:{profiles:[],groups:[],clients:[],accessPoints:[]});
      }
      if(key==='GET /api/status') return send(200,{version:'0.1.0', mode:'development', networkActive:false, modules, moduleVersions:installedModuleVersions(moduleVersions)});
      if(key==='GET /api/connection-journal'){
        const data=await connectionJournal.poll();const client=url.searchParams.get('client');
        const blocked=blockedJournal.snapshot();
        const clients=await localClients({includeTraffic:false});
        const connections=accessPoints.describe(describeConnections([...data.connections,...blocked.connections],{clients}));
        return send(200,{...data,blockedSources:blocked.sources,connections:client?connections.filter(row=>row.sourceIP===client):connections});
      }
      if(req.method==='DELETE' && url.pathname.startsWith('/api/connection-journal/')){
        const id=decodeURIComponent(url.pathname.slice('/api/connection-journal/'.length));
        try{return await connectionJournal.close(id)?send(200,{ok:true}):send(404,{error:"Connection is already closed."});}
        catch{return send(502,{error:"Could not close the connection."});}
      }
      if(key==='GET /api/clients') return send(200,{clients:[...await localClients(),...await accessPoints.remoteClients()]});
      if(key==='PUT /api/clients/name') {
        if(!transitContains(clientSetup(),body?.ip))return send(400,{error:'The address is outside the transit client network.'});
        try{return send(200,store.saveClientSettings(body,{transit:true}));}catch(error){return send(400,{error:error.message});}
      }
      if(key==='POST /api/clients/static') { try { const lease=await filterPolicy.mutate(()=>store.saveClientSettings(body)); await clientLeasesApply(store.staticLeases()).catch(error=>console.error('FreedomGate: leases apply failed:', error.message)); return send(200,lease); } catch(error) { return send(400,{error:error.message}); } }
      if(req.method==='DELETE' && /^\/api\/clients\/static\/[0-9a-f:]+$/i.test(url.pathname)) { const mac=decodeURIComponent(url.pathname.split('/').pop()); const ok=await filterPolicy.mutate(()=>store.unpinStaticLease(mac)); await clientLeasesApply(store.staticLeases()).catch(error=>console.error('FreedomGate: leases apply failed:', error.message)); return send(ok?200:404,{ok}); }
      if(req.method==='GET' && url.pathname.startsWith('/api/rule-favicons/')){
        const match=/^\/api\/rule-favicons\/v1\/([a-z0-9.-]+)$/.exec(url.pathname),domain=match?.[1];
        if(!domain || faviconDomain(domain)!==domain)return send(404,{error:'Rule favicon not found.'});
        const bytes=await ruleFavicons.get(domain);
        if(!bytes){res.setHeader('Cache-Control','no-store');res.setHeader('Retry-After','60');return send(503,{error:'Rule favicon is unavailable.'});}
        res.writeHead(200,{'Content-Type':faviconType(bytes),'Content-Length':bytes.length,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"});return res.end(bytes);
      }
      if(req.method==='GET' && url.pathname.startsWith('/api/service-icons/')){
        const match=/^\/api\/service-icons\/([a-f0-9]{40})\/([a-z0-9][a-z0-9-]*)\.(svg|png|webp)$/.exec(url.pathname);
        if(!match || !Object.hasOwn(serviceIcons.manifest.icons,match[2]) || match[1]!==(serviceIcons.manifest.icons[match[2]].revision || serviceIcons.manifest.revision) || (serviceIcons.manifest.icons[match[2]].format || 'png')!==match[3])return send(404,{error:'Service icon not found.'});
        const etag='"'+serviceIcons.manifest.icons[match[2]].sha+'"';
        const headers={'Cache-Control':'private, max-age=31536000, immutable','ETag':etag,'X-Content-Type-Options':'nosniff'};
        if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end();}
        const bytes=await serviceIcons.get(match[2]);
        if(!bytes){res.setHeader('Cache-Control','no-store');res.setHeader('Retry-After','60');return send(503,{error:'Service icon is unavailable.'});}
        res.writeHead(200,{...headers,'Content-Type':{svg:'image/svg+xml',png:'image/png',webp:'image/webp'}[match[3]],'Content-Length':bytes.length,'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"});return res.end(bytes);
      }
      if(key==='GET /api/domain-lists/search'){const abort=new AbortController();const disconnected=()=>{if(!res.writableEnded)abort.abort();};res.once('close',disconnected);try{const presets=await presetSearch.search(url.searchParams.get('q'),{signal:abort.signal});if(!res.destroyed)return send(200,{presets,preparation:domainCatalogPreparation()});return;}catch(error){if(res.destroyed)return;throw error;}finally{res.removeListener('close',disconnected);}}
      if(key==='GET /api/domain-lists') return send(200,domainListsStatus());
      if(key==='POST /api/domain-lists/update') { try { return send(200,await refreshDomainLists()); } catch(error) { return send(502,{error:error.message}); } }
      if(req.method==='GET' && /^\/api\/domain-lists\/[\w!@%-]+$/.test(url.pathname)) { const id=decodeURIComponent(url.pathname.split('/').pop()); const domains=domainListDomains(id); return domains===null ? send(404,{error:"Preset not found."}) : send(200,{id,domains}); }
      if(key==='GET /api/zapret') return send(200,store.zapretSettings());
      if(key==='PUT /api/zapret') {
        if(!session.csrf) return send(401,{error:"Authentication is required."});
        let saved;
        try{saved=store.updateZapretSettings(body);}catch(error){return send(400,{error:error.message});}
        try {
          const applied=await zapretApply({settings:saved,strategy:saved.strategy||null});
          if(!applied.ok)return send(502,{...saved,error:applied.error || "Failed to apply the strategy."});
          return send(200,{...saved,applied});
        } catch(error) {
          return send(502,{...saved,error:error.message});
        }
      }
      if(key==='GET /api/zapret/status') { try { return send(200,await zapretStatus()); } catch(error) { return send(200,{ok:false,error:error.message}); } }
      if(key==='POST /api/zapret/autotune') {
        if(!session.csrf) return send(401,{error:"Authentication is required."});
        let target;
        try { target=normalizeTarget(body.target); } catch(error) { return send(400,{error:error.message}); }
        const current=store.zapretSettings();
        const candidate={...current,...body};
        const plan=await runAutotune(candidate,{target,probe:zapretProbe ? (strategy,target)=>zapretProbe(strategy,target,candidate) : null});
        if(!plan.ok) return send(503,{error:plan.results[0]?.error || "Failed to find a working strategy.",results:plan.results,target});
        const winner={...candidate,mode:plan.mode,strategy:plan.strategy};
        const applied=await zapretApply({settings:winner,strategy:plan.strategy});
        if(!applied.ok)return send(502,{error:applied.error || "Failed to apply the strategy."});
        const settings=store.updateZapretSettings(winner);
        return send(200,{settings,plan});
      }
      if(req.method==='POST'){
        const bulkPath=/^\/api\/(profiles|connection-groups|gateway-subscriptions|clients|routes\/(groups|devices|locals))\/bulk$/.exec(url.pathname);
        if(bulkPath){const kind=bulkPath[2]?'route-'+bulkPath[2]:({'connection-groups':'groups','gateway-subscriptions':'subscriptions'}[bulkPath[1]] || bulkPath[1]);try{return send(200,await tableBulk(kind,body));}catch(error){return send(error.status || 400,{error:error.message,...dnsErrorDetails(error)});}}
      }
      if(url.pathname.startsWith('/api/gateway-subscriptions')){
        res.setHeader('Cache-Control','no-store');
        if(!roles[session.role].includes('profiles:write'))return send(403,{error:'Insufficient permissions.'});
        try{
          if(key==='GET /api/gateway-subscriptions')return send(200,gatewaySubscriptions.list());
          if(key==='POST /api/gateway-subscriptions/preview'){const controller=new AbortController(),abort=()=>controller.abort();res.once('close',abort);try{return send(200,await gatewaySubscriptions.preview(body,{signal:controller.signal}));}finally{res.removeListener('close',abort);}}
          if(key==='POST /api/gateway-subscriptions')return send(201,await gatewaySubscriptions.save(null,body));
          const match=/^\/api\/gateway-subscriptions\/([\w-]+)(?:\/(refresh|settings))?$/.exec(url.pathname);
          if(match){const id=match[1];if(req.method==='GET' && !match[2])return send(200,gatewaySubscriptions.details(id));
            if(req.method==='PUT' && match[2]==='settings')return send(200,await gatewaySubscriptions.configure(id,body));
            if(req.method==='POST' && match[2]==='refresh')return send(200,await gatewaySubscriptions.refresh(id,{profileId:body.profileId}));
            if(req.method==='PUT' && !match[2])return send(200,await gatewaySubscriptions.save(id,body));
            if(req.method==='DELETE' && !match[2])return send(200,gatewaySubscriptions.remove(id));}
          return send(404,{error:'Subscription not found.'});
        }catch(error){return send(error.status || 400,{error:error.message,...(error.code?{code:error.code,inUse:error.inUse}: {})});}
      }
      if(key==='GET /api/connection-groups') return send(200,automaticGateways.groups());
      if(req.method==='POST' && /^\/api\/profiles\/[\w-]+\/(tls-fingerprint|tls-records)$/.test(url.pathname)){
        const id=url.pathname.split('/')[3];
        if(diagnosticRunning || gatewaySubscriptions.isBusy(id))return send(409,{error:'Wait for the current operation to finish.'});
        const records=url.pathname.endsWith('/tls-records'),actions=records?recordActions:fingerprintActions,configure=records?recordConfig:fingerprintConfig;
        const write=async value=>{
          const previous=store.profileSnapshot(id);if(!previous)throw Error('Gateway not found.');
          const row=configure(previous,value);store.db.prepare('UPDATE profile_configs SET config=? WHERE profile_id=?').run(row.config,id);const written=fingerprintState(id);
          try{await applyRoutesIfReady(store,supervisor);}
          catch(error){if(store.profileSnapshot(id)?.config?.config===row.config)store.db.prepare('UPDATE profile_configs SET config=? WHERE profile_id=?').run(previous.config.config,id);await applyRoutesIfReady(store,supervisor).catch(()=>{});throw error;}
          if(fingerprintState(id)!==written)throw Error(records?'The TLS record result is stale. Run diagnostics again.':'The fingerprint result is stale. Run diagnostics again.');return written;
        };
        try{return send(200,await inlineChanges.enqueue(async()=>{
          if(records && body.disable===true){if(!recordsEnabled(store.profileSnapshot(id)))throw Error('TLS record splitting is not enabled.');await write(undefined);return {ok:true,applied:false};}
          return actions.change(id,body.actionId,records?body.variant:body.fingerprint,{key:()=>fingerprintState(id),write});
        }));}catch(error){return send(409,{error:error.message});}
      }
      if(req.method==='POST' && /^\/api\/profiles\/[\w-]+\/diagnostics$/.test(url.pathname)) {
        const id=url.pathname.split('/')[3];
        let diagnosticProfile=store.profiles().find(profile=>profile.id===id);
        if(!diagnosticProfile)return send(404,{error:'Gateway not found.'});
        diagnosticProfile={...diagnosticProfile,enabled:true};
        const localDiagnostic=isLocalDiagnostic(diagnosticProfile);
        if(!supervisor?.diagnoseGateway)return send(503,{error:'Diagnostics are unavailable.'});
        if(diagnosticRunning)return send(409,{error:'Diagnostics are already running.'});
        if(body.domains!==undefined){
          let domains,providers,endpointDns,dnsFamily,identityProfile;
          try{
            domains=normalizeDiagnosticDomains(body.domains);
            identityProfile=dnsIdentityProfile(body.dnsIdentityProfile);if(identityProfile && body.dns!==true)throw Error('DNS identity observation requires DNS checks.');
            dnsFamily=body.dnsFamily ?? 4;if(![4,6].includes(dnsFamily))throw Error('Invalid DNS transport family.');
            providers=dnsMatrixProviders(body.dnsProviders).map(row=>row.id);
            const source=body.endpointDnsSource ?? 'doh';
            if(!localDiagnostic && body.endpoint===true && !['system','doh'].includes(source))throw Error('Invalid endpoint DNS parameters.');
            endpointDns={source,provider:dnsMatrixProviders([!localDiagnostic && body.endpoint===true?(body.endpointDnsProvider ?? providers[0]):providers[0]])[0].id};
          }catch(error){return send(400,{error:error.message});}
          const controller=new AbortController(),abort=()=>controller.abort();
          const streaming=req.headers.accept==='application/x-ndjson';
          const checks={https:true,dnsIdentity:!!identityProfile,tlsRecords:!localDiagnostic && !['tor','lantern','geph'].includes(diagnosticProfile.engine) && body.tlsRecords===true,tlsFingerprints:!localDiagnostic && !['tor','lantern','geph'].includes(diagnosticProfile.engine) && body.tlsFingerprints===true,endpoint:!localDiagnostic && !['tor','lantern','geph'].includes(diagnosticProfile.engine) && body.endpoint===true,uplink:!localDiagnostic && body.uplink===true,dns:body.dns===true,sni:body.sni===true,transfer:body.transfer===true,tlsVersions:body.tlsVersions===true,http3:body.http3===true && !gatewayUsesTcpOnly(store.profiles(),id),mtu:!localDiagnostic && !['tor','lantern','geph'].includes(diagnosticProfile.engine) && body.endpoint===true && body.mtu===true,pairedTransfer:!localDiagnostic && body.pairedTransfer===true,speedtest:body.speedtest===true,protocols:body.protocols===true};
          const parameters={domains,...(checks.dnsIdentity?{dnsIdentity:{profile:identityProfile.id}}:{}),...(checks.tlsVersions || checks.http3?{protocolDns:{provider:providers[0],family:4}}:{}),...(checks.dns?{dns:{providers,family:dnsFamily}}:{}),...(checks.endpoint?{endpoint:{...endpointDns,providers:[...new Set([endpointDns.provider,...(body.dnsProviders?providers:[])])].slice(0,2),tcpCapture:body.tcpCapture===true}}:{})};
          const startedAt=new Date().toISOString();let environment;
          const identity=()=>{let value;try{value=supervisor.gatewayLocations?.get(diagnosticProfile);}catch{}return {state:value?.status==='ok'?'available':'unavailable',observation:'cached-gateway-location',...(value?.status==='ok'?Object.fromEntries(['ip','country','countryCode','city','provider','asn','source','checkedAt'].map(key=>[key,value[key] ?? null])):{})};};
          const decorate=(report,finishedAt=null)=>diagnosticMetadata(report,{environment,startedAt,finishedAt,checks,parameters:(report.torConnection && report.torConnection.outcome!=='ok' || report.lanternConnection && report.lanternConnection.outcome!=='ok' || report.gephConnection && report.gephConnection.outcome!=='ok')?Object.fromEntries(Object.entries(parameters).filter(([key])=>key!=='domains')):parameters});
          const event=value=>{if(streaming && !res.destroyed)res.write(JSON.stringify(value)+'\n');};
          res.once('close',abort);diagnosticRunning=true;let releaseGateway;
          try{
            if(streaming){res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no'});res.flushHeaders();}
            event({type:'progress',progress:{state:'running',startedAt,steps:[{id:'preparing',state:'running'}]}});
            releaseGateway=await diagnosticGatewaySession(store,supervisor,id,{signal:controller.signal});
            if(!gatewayUsesTcpOnly(store.profiles(),id))await supervisor.checkGatewayConnection?.(id,{signal:controller.signal});
            const fakeIpRanges=[store.dnsSettings(),supervisor._lastSettings].filter(settings=>settings?.enhancedMode==='fake-ip').map(settings=>settings.fakeIpRange).filter(Boolean);
            const blocklistLookup=diagnosticBlocklist.snapshot(),cdnSnapshot=cdnRanges.snapshot();
            const isolatedTls=async(collector,actions,{signal,onProgress})=>{
              const snapshot=store.profileSnapshot(id),key=fingerprintState(id),context=supervisor.diagnosticFingerprintContext?.(id);
              const isCurrent=()=>fingerprintState(id)===key && (!context?.matchesConfig || context.matchesConfig(snapshot.config.config)) && (!context?.isCurrent || context.isCurrent());
              const value=await collector({snapshot,...context,runtimeAvailable:!!context,wrapped:!!snapshot.profile.gateway_id,signal,onProgress,isCurrent});
              if(value.recommendations?.length && isCurrent())value.actionId=actions.remember(id,snapshot,key,value.recommendations);
              return value;
            };
            const result=await diagnoseDomains({domains,checks,...(diagnosticProfile.engine==='tor'?{budgetMs:420000}:{}),profile:diagnosticProfile,local:localDiagnostic,signal:controller.signal,
              onProgress:value=>event({...value,report:decorate({...value.report,egressIdentity:identity()})}),
              services:{
                ...(gatewayInChain(store.profiles(),id,'geph')?{geph:async options=>{const gephId=gatewayInChain(store.profiles(),id,'geph')?.id;const result=await waitForLantern(supervisor.geph?.entries.get(gephId),options);if(result.outcome==='ok')await supervisor.checkGatewayConnection?.(id,{signal:options.signal});return result;}}:{}),
                ...(gatewayUsesLantern(store.profiles(),id)?{lantern:async options=>{const lanternId=gatewayInChain(store.profiles(),id,'lantern')?.id;const result=await waitForLantern(supervisor.lantern?.entries.get(lanternId),options);if(result.outcome==='ok')await supervisor.checkGatewayConnection?.(id,{signal:options.signal});return result;}}:{}),
                ...(gatewayInChain(store.profiles(),id,'tor')?{tor:async options=>{const torId=gatewayInChain(store.profiles(),id,'tor')?.id;const result=await waitForTor(supervisor.tor?.entries.get(torId),options);if(result.outcome==='ok')await supervisor.checkGatewayConnection?.(id,{signal:options.signal});return result;}}:{}),
                prepare:async()=>{let engines=[];try{engines=supervisor.diagnosticEngines?.(id) || [];}catch{}environment=await diagnosticEnvironment({engines,python:true,zapret:checks.endpoint || diagnosticProfile.engine==='zapret'});return environment;},
                cdn:cdnSnapshot,
                fakeIpRanges,
                identity,
                blocklist:domain=>blocklistLookup(domain),
                gateway:options=>supervisor.diagnoseGateway(id,options),
                direct:options=>{const direct=store.profiles().find(row=>row.engine==='direct');if(!direct)throw Error('Direct connection is unavailable.');return supervisor.diagnoseGateway(direct.id,options);},
                endpoint:signal=>diagnoseEndpoint(gatewayPeer(store.profileSnapshot(id)),{signal,probe:diagnosticEndpoint,dnsSource:endpointDns.source,dohProvider:endpointDns.provider,dohProviders:[...new Set([endpointDns.provider,...(body.dnsProviders?providers:[])])].slice(0,2),resolveDoh:diagnosticEndpointDns,capture:body.tcpCapture===true,fakeIpRanges}),
                mtu:({endpoint,signal})=>diagnosticProfile.gatewayId || diagnosticProfile.gateway_id?Promise.resolve({state:'unavailable',outcome:'unavailable',reason:'wrapped-route',attempts:[]}):endpoint?.addresses?.length?diagnosticMtu({address:endpoint.addresses[0]},{signal}):Promise.resolve({state:'unavailable',outcome:'unavailable',reason:'endpoint-address-unavailable',attempts:[]}),
                endpointRoute:({endpoint,signal})=>endpoint?.addresses?.length?diagnosticRoute({addresses:endpoint.addresses.slice(0,2),port:endpoint.port},{signal}):Promise.resolve({state:'unavailable',reason:'endpoint-address-unavailable',results:[]}),
                endpointDetailed:signal=>diagnoseEndpoint(gatewayPeer(store.profileSnapshot(id)),{signal,probe:diagnosticEndpoint,dnsSource:endpointDns.source,dohProvider:endpointDns.provider,dohProviders:[...new Set([endpointDns.provider,...(body.dnsProviders?providers:[])])].slice(0,2),resolveDoh:diagnosticEndpointDns,capture:true,fakeIpRanges}),
                pathComparison:({signal,onProgress,endpoint})=>{
                  if(body.comparePaths===false)return Promise.resolve({state:'completed',outcome:'unavailable',reason:'comparison-disabled',results:[]});
                  const snapshot=store.profileSnapshot(id),initial=proxySnapshotFingerprint(snapshot),profiles=store.profiles();
                  return diagnosticComparison({snapshot,endpoint,signal,onProgress,
                    candidates:gatewayWrapCandidates(profiles,id).filter(row=>gatewayChainAvailable(profiles,row.id)),
                    verifyControl:(controlId,options)=>supervisor.diagnoseGateway(controlId,options),
                    getControl:controlId=>supervisor.diagnosticControl?.(controlId),
                    isCurrent:()=>proxySnapshotFingerprint(store.profileSnapshot(id))===initial});
                },
                tlsFingerprints:options=>isolatedTls(diagnosticFingerprints,fingerprintActions,options),
                tlsRecords:options=>isolatedTls(diagnosticRecords,recordActions,options),
                strategies:({signal,onProgress,endpoint,domain})=>{const snapshot=store.profileSnapshot(id),initial=proxySnapshotFingerprint(snapshot);return diagnosticStrategies({snapshot,endpoint,domain,signal,onProgress,isCurrent:()=>proxySnapshotFingerprint(store.profileSnapshot(id))===initial});},
                dnsDirect:(request,options)=>diagnosticDns({...request,providers,family:dnsFamily},options),
                dnsIdentity:options=>supervisor.diagnoseDnsIdentity(id,{...options,profile:identityProfile?.id,providers,family:dnsFamily}),
                dnsGateway:options=>supervisor.diagnoseGatewayDns(id,{...options,providers,family:dnsFamily}),
                sniDirect:(request,options)=>Promise.resolve(diagnosticSni({...request,fakeIpRanges},options)).then(summarizeSni),
                sniGateway:options=>supervisor.diagnoseGatewaySni(id,{...options,fakeIpRanges}),
                tlsVersions:options=>supervisor.diagnoseTlsVersions?.(id,{...options,provider:providers[0]}) || Promise.resolve({state:'completed',outcome:'unavailable',attempts:[]}),
                http3:options=>supervisor.diagnoseHttp3?.(id,{...options,provider:providers[0]}) || Promise.resolve({state:'completed',outcome:'unavailable',attempts:[]}),
                transfer:options=>supervisor.diagnoseTransfer(id,options),
                pairedTransfer:options=>supervisor.compareTransfer?.(id,options) || Promise.resolve({state:'completed',outcome:'unavailable',reason:'probe-unavailable',results:[]}),
                protocols:options=>supervisor.diagnoseProtocols?supervisor.diagnoseProtocols(id,{...options,provider:providers[0]}):Promise.resolve({state:'completed',outcome:'unavailable',protocols:{},attempts:[]}),
                speedtest:options=>supervisor.diagnoseSpeed?supervisor.diagnoseSpeed(id,options):Promise.resolve({state:'completed',outcome:'unavailable',attempts:[],metrics:{}})
              }});
            delete result.environment;
            const report=decorate(result,result.finishedAt);
            await releaseGateway?.();
            if(streaming){event({type:'result',report});res.end();try{store.recordEvent(actor,auditAction(req.method,publicRequest?publicAuditPath:req.url,eventDetail),200);}catch{}return;}
            return send(200,report);
          }catch{
            const error=controller.signal.aborted?'Diagnostic cancelled.':'Failed to run gateway diagnostics.';
            if(streaming){event({type:'error',error});res.end();try{store.recordEvent(actor,auditAction(req.method,publicRequest?publicAuditPath:req.url,eventDetail),503);}catch{}return;}
            return send(503,{error});
          }finally{try{await releaseGateway?.();}catch{console.error('FreedomGate: failed to restore gateway after diagnostics.');}diagnosticRunning=false;res.removeListener('close',abort);}
        }
        let dnsRequest,sniName,endpointDns;
        if(!localDiagnostic && body.endpoint===true){
          try{const source=body.endpointDnsSource ?? 'doh';if(!['system','doh'].includes(source))throw Error();endpointDns={source,...(source==='doh'?{provider:dnsMatrixProviders([body.endpointDnsProvider ?? dnsMatrixProviders()[0].id])[0].id}:{}),...(body.tcpCapture===true?{tcpCapture:true}:{})};}
          catch{return send(400,{error:'Invalid endpoint DNS parameters.'});}
        }
        if(body.sni===true){try{sniName=normalizeDnsMatrixName(body.sniName);}catch{return send(400,{error:'Invalid SNI diagnostic parameters.'});}}
        if(body.dns===true){
          try{dnsRequest={name:normalizeDnsMatrixName(body.dnsName),providers:dnsMatrixProviders(body.dnsProviders).map(row=>row.id)};}
          catch{return send(400,{error:'Invalid DNS matrix parameters.'});}
        }
        const controller=new AbortController(),abort=()=>controller.abort();
        res.once('close',abort);diagnosticRunning=true;let releaseGateway;
        const streaming=req.headers.accept==='application/x-ndjson';
        const steps=['preparing','websites',...(!localDiagnostic && body.endpoint===true?['server']:[]),...(!localDiagnostic && body.uplink===true?['internet']:[]),...(dnsRequest?(localDiagnostic?['dns-gateway']:['dns-direct','dns-gateway']):[]),...(sniName?(localDiagnostic?['sni-gateway']:['sni-direct','sni-gateway']):[]),...(body.transfer===true?['downloads']:[])].map(id=>({id,state:'pending'}));
        const measurementStartedAt=new Date().toISOString();
        let report,environment,checks,parameters;
        const event=value=>{if(streaming && !res.destroyed)res.write(JSON.stringify(value)+'\n');};
        const snapshot=()=>report?diagnosticMetadata(diagnosticContext(structuredClone({...report,progress:{state:'running',startedAt:measurementStartedAt,steps}}),diagnosticProfile),{environment,startedAt:measurementStartedAt,finishedAt:null,checks,parameters}):null;
        const progress=(id,done=false)=>{
          const step=steps.find(row=>row.id===id);step.state=done?'finished':'running';
          event({type:'progress',progress:{state:'running',startedAt:measurementStartedAt,steps:structuredClone(steps)},...(done && report?{report:snapshot()}:{})});
        };
        if(streaming){res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no','Referrer-Policy':'same-origin'});res.flushHeaders();}
        try{
          progress('preparing');
          releaseGateway=await diagnosticGatewaySession(store,supervisor,id,{signal:controller.signal});
          await supervisor.checkGatewayConnection?.(id,{signal:controller.signal});
          checks={https:true,endpoint:!localDiagnostic && !['tor','lantern','geph'].includes(diagnosticProfile.engine) && body.endpoint===true,uplink:!localDiagnostic && body.uplink===true,dns:!!dnsRequest,sni:!!sniName,transfer:body.transfer===true};
          parameters={...(endpointDns?{endpoint: endpointDns}:{}),...(dnsRequest?{dns:dnsRequest}:{}),...(sniName?{sni:{name:sniName}}:{})};
          let engines=[];try{engines=supervisor.diagnosticEngines?.(id) || [];}catch{}
          environment=await diagnosticEnvironment({engines,python:true,zapret:checks.endpoint || diagnosticProfile.engine==='zapret' || (diagnosticProfile.engine==='outline' && diagnosticProfile.dpiBypass && !diagnosticProfile.gatewayId)});
          if(controller.signal.aborted)throw Error('Diagnostic cancelled.');
          progress('preparing',true);progress('websites');
          report=await supervisor.diagnoseGateway(id,{signal:controller.signal});
          // A separately observed cached exit identity is context, not proof of this run's path.
          let identity;try{identity=supervisor.gatewayLocations?.get(diagnosticProfile);}catch{}
          report.egressIdentity={state:identity?.status==='ok'?'available':'unavailable',observation:'cached-gateway-location',...(identity?.status==='ok'?Object.fromEntries(['ip','country','countryCode','city','provider','asn','source','checkedAt'].map(key=>[key,identity[key] ?? null])):{})};
          progress('websites',true);
          if(!localDiagnostic && body.endpoint===true && !controller.signal.aborted){
            progress('server');
            try{report.endpointControl=await diagnoseEndpoint(gatewayPeer(store.profileSnapshot(id)),{signal:controller.signal,probe:diagnosticEndpoint,dnsSource:endpointDns.source,dohProvider:endpointDns.provider,resolveDoh:diagnosticEndpointDns,capture:body.tcpCapture===true,fakeIpRanges:[store.dnsSettings(),supervisor._lastSettings].filter(settings=>settings?.enhancedMode==='fake-ip').map(settings=>settings.fakeIpRange)});}
            catch{report.endpointControl={state:'unavailable',reason:'endpoint-probe-unavailable'};}
            progress('server',true);
          }
          // Separate controls: a successful uplink does not verify the gateway's path.
          if(!localDiagnostic && body.uplink===true && !controller.signal.aborted){
            progress('internet');
            try{report.uplinkControl=await diagnosticUplink({signal:controller.signal});}
            catch{report.uplinkControl={ok:false,error:'Uplink diagnostics are unavailable.'};}
            progress('internet',true);
          }
          if(dnsRequest && !controller.signal.aborted){
            if(!localDiagnostic){progress('dns-direct');try{report.dnsMatrix=await diagnosticDns(dnsRequest,{signal:controller.signal});}
            catch{report.dnsMatrix={ok:false,state:'unavailable',error:'DNS matrix is unavailable.'};}progress('dns-direct',true);}
            if(!controller.signal.aborted){
              progress('dns-gateway');
              try{report.gatewayDnsMatrix=supervisor.diagnoseGatewayDns?await supervisor.diagnoseGatewayDns(id,{...dnsRequest,signal:controller.signal}):{ok:false,state:'unavailable'};}
              catch{report.gatewayDnsMatrix={ok:false,state:'unavailable'};}
              progress('dns-gateway',true);
              if(!localDiagnostic)report.dnsPathComparisons=compareDnsPaths(report.dnsMatrix,report.gatewayDnsMatrix);
            }
          }
          if(sniName && !controller.signal.aborted){
            const fakeIpRanges=[store.dnsSettings(),supervisor._lastSettings].filter(settings=>settings?.enhancedMode==='fake-ip').map(settings=>settings.fakeIpRange).filter(Boolean);
            if(!localDiagnostic){progress('sni-direct');try{report.sniControl=summarizeSni(await diagnosticSni({name:sniName,fakeIpRanges},{signal:controller.signal}));}
            catch{report.sniControl={ok:false,state:'unavailable'};}progress('sni-direct',true);}
            if(!controller.signal.aborted){
              progress('sni-gateway');
              try{report.gatewaySniControl=supervisor.diagnoseGatewaySni?await supervisor.diagnoseGatewaySni(id,{name:sniName,fakeIpRanges,signal:controller.signal}):{ok:false,state:'unavailable'};}
              catch{report.gatewaySniControl={ok:false,state:'unavailable'};}
              progress('sni-gateway',true);
            }
          }
          if(body.transfer===true && !controller.signal.aborted){
            progress('downloads');
            try{report.transfer=supervisor.diagnoseTransfer?await supervisor.diagnoseTransfer(id,{signal:controller.signal}):{ok:false,outcome:'unavailable'};}
            catch{report.transfer={ok:false,outcome:'unavailable'};}
            progress('downloads',true);
          }
          if(controller.signal.aborted)throw Error('Diagnostic cancelled.');
          diagnosticContext(report,diagnosticProfile);
          report.progress={state:'completed',startedAt:measurementStartedAt,steps};
          const result=diagnosticMetadata(report,{environment,startedAt:measurementStartedAt,finishedAt:new Date().toISOString(),checks,parameters});
          await releaseGateway?.();
          if(streaming){event({type:'result',report:result});res.end();try{store.recordEvent(actor,auditAction(req.method,publicRequest?publicAuditPath:req.url,eventDetail),200);}catch{}return;}
          return send(200,result);
        }
        catch{
          const error=controller.signal.aborted?'Diagnostic cancelled.':'Failed to run gateway diagnostics.';
          if(streaming){event({type:'error',error});res.end();try{store.recordEvent(actor,auditAction(req.method,publicRequest?publicAuditPath:req.url,eventDetail),503);}catch{}return;}
          return send(503,{error});
        }
        finally{try{await releaseGateway?.();}catch{console.error('FreedomGate: failed to restore gateway after diagnostics.');}diagnosticRunning=false;res.removeListener('close',abort);}
      }
      if(key==='GET /api/profiles/telemetry') return send(200,{...(supervisor?.telemetry ? await supervisor.telemetry(store.profiles(),automaticGateways.groups()) : {available:false,profiles:{},groups:{}}),subscriptionRecovery:subscriptionRecovery.snapshot()});
      if(key==='POST /api/connection-groups' || /^\/api\/connection-groups\/[\w-]+$/.test(url.pathname) && ['PUT','DELETE'].includes(req.method)) {
        try {
          const result=await inlineChanges.enqueue(async()=>{
            const previous=store.db.prepare('SELECT * FROM connection_groups').all();
            try {
              const id=req.method==='POST'?null:url.pathname.split('/').pop();
              const value=req.method==='DELETE'?store.removeConnectionGroup(id):store.saveConnectionGroup(id,body);
              if(!value)return null;
              await applyRoutesIfReady(store,supervisor);
              return req.method==='DELETE'?{ok:true}:value;
            } catch(error){
              store.db.exec('DELETE FROM connection_groups');
              const insert=store.db.prepare('INSERT INTO connection_groups (id,name,members,created_at,builtin,enabled,auto_settings,kind,region_settings,selection_settings,health_settings) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
              for(const row of previous)insert.run(row.id,row.name,row.members,row.created_at,row.builtin,row.enabled,row.auto_settings,row.kind,row.region_settings,row.selection_settings,row.health_settings);
              await applyRoutesIfReady(store,supervisor).catch(()=>{});
              throw error;
            }
          });
          return result?send(req.method==='POST'?201:200,result):send(404,{error:'Group not found.'});
        } catch(error){return send(400,{error:error.message});}
      }
      if(req.method==='GET' && /^\/api\/profiles\/[\w-]+\/config$/.test(url.pathname)) {
        res.setHeader('Cache-Control','no-store');
        if(!roles[session.role].includes('profiles:write'))return send(403,{error:"Insufficient permissions."});
        const snapshot=store.profileSnapshot(url.pathname.split('/')[3]);
        if(!snapshot)return send(404,{error:"Connection not found."});
        try{return send(200,gatewayEditor(snapshot));}catch(error){return send(400,{error:error.message});}
      }
      if(key==='GET /api/changes/status')return send(200,inlineChanges.status());
      if(key==='GET /api/profiles') {
        const subscriptionMembership=gatewaySubscriptions.membership();
        const managedIds=new Set(gatewayDeployments.list().map(row=>row.profileId).filter(Boolean));
        return send(200,store.profiles().map(profile=>({...profile,...subscriptionMembership.get(profile.id),managed:managedIds.has(profile.id),automaticActive:!!supervisor?.autoEnabledIds?.has(profile.id),...(profile.engine==='geph'?{geph:supervisor?.geph?.status()?.[profile.id] || {state:'stopped'}}:{}),...(profile.engine==='lantern'?{lantern:supervisor?.lantern?.status()?.[profile.id] || {state:'stopped'}}:{}),...(profile.engine==='tor'?{tor:supervisor?.tor?.status()?.[profile.id] || {state:'stopped'}}:{})})));
      }
      if(req.method==='PUT' && /^\/api\/profiles\/[\w-]+$/.test(url.pathname)) {
        const id=url.pathname.split('/').pop(),previous=store.profileSnapshot(id);
        if(gatewaySubscriptions.isBusy(id))return send(409,{error:'This subscription is already updating.'});
        if(!previous)return send(404,{error:"Connection not found."});
        if(previous.profile.engine==='geph'){
          try{return send(200,await inlineChanges.enqueue(async()=>{
            const snapshot=store.profileSnapshot(id);
            try{if(body.enabled===true)verifyGeph(gephBinary());const updated=store.updateProfile(id,body);await applyRoutesIfReady(store,supervisor);return updated;}
            catch(error){store.restoreProfile(snapshot);await applyRoutesIfReady(store,supervisor).catch(()=>{});throw error;}
          }));}catch(error){return send(400,{error:error.message,...dnsErrorDetails(error)});}
        }
        if(gatewaySubscriptions.membership().has(id) && (['value','editor','username','password','fields','settings'].some(key=>Object.hasOwn(body,key)) || Object.hasOwn(body,'name') && body.name!==previous.profile.name))return send(409,{error:'Connection parameters are managed by the subscription.'});
        if(previous.profile.engine==='lantern' && body.enabled===true){try{verifyLantern(lanternBinary());}catch(error){return send(400,{error:error.message});}}
        if(Object.keys(body).length===1 && Object.hasOwn(body,'enabled')){
          try{if(body.enabled!==false)await assertNoResolvedAccessPointGateway(store.previewGatewayChange(body,id),()=>accessPoints.repository.all());const updated=await inlineChanges.change(()=>{
            const snapshot=store.profileSnapshot(id);
            try{const updated=store.updateProfile(id,body);supervisor?.validateDns?.(store.dnsSettings(),{...supervisor._routes,profiles:store.profiles()});return updated;}
            catch(error){store.restoreProfile(snapshot);throw error;}
          });return send(200,{...updated,apply:inlineChanges.status()});}
          catch(error){return send(400,{error:error.message,...dnsErrorDetails(error)});}
        }
        try {if(!(body.enabled===false && body.value===undefined && body.editor===undefined))await assertNoResolvedAccessPointGateway(store.previewGatewayChange(body,id),()=>accessPoints.repository.all());}catch(error){return send(400,{error:error.message});}
        try{return send(200,await inlineChanges.enqueue(async()=>{
          const snapshot=store.profileSnapshot(id);if(!snapshot)throw new HttpError(404,'Gateway not found.');
          try{const updated=store.updateProfile(id,body);await applyRoutesIfReady(store,supervisor);return updated;}
          catch(error){store.restoreProfile(snapshot);await applyRoutesIfReady(store,supervisor).catch(()=>{});throw error;}
        }));}catch(error){return send(error.status || 400,{error:error.message,...dnsErrorDetails(error)});}
      }
      if(key==='POST /api/profiles') return send(201,store.addProfile(body));
      if(key==='POST /api/profiles/import') return inlineChanges.enqueue(async()=>{
        let profile;
        try {await assertNoResolvedAccessPointGateway(store.previewGatewayChange(body),()=>accessPoints.repository.all());profile=store.importProfiles(body);await applyRoutesIfReady(store,supervisor);return send(201,profile.length===1?profile[0]:{profiles:profile});}
        catch(error){
          if(profile){for(const row of profile)store.removeProfile(row.id);await applyRoutesIfReady(store,supervisor).catch(()=>{});}
          return send(400,{error:error.message});
        }
      });
      if(req.method==='PUT' && /^\/api\/routes\/(groups|devices|locals)\/[\w-]+\/enabled$/.test(url.pathname)) {
        const [, , ,kind,id]=url.pathname.split('/');
        const rows=kind==='groups'?store.routeGroups():kind==='devices'?store.deviceRoutes():filterPolicy.localRoutes();
        const previous=rows.find(row=>row.id===id);
        if(kind==='locals' && id!==SYSTEM_LOCAL_ID && localRouteLocked(id))return send(400,{error:SYSTEM_LOCAL_ERROR});
        if(!previous)return send(404,{error:"Rule not found."});
        try {
          const result=await inlineChanges.change(async()=>{return filterPolicy.mutate(()=>kind==='locals' && id===SYSTEM_LOCAL_ID?store.setSystemLocalNameEnabled(body.enabled):store.setRouteEnabled(kind,id,body.enabled));});
          return send(200,{...result,apply:inlineChanges.status()});
        }catch(error){return send(400,{error:error.message});}
      }
      if(key==='GET /api/routes/overlaps')return send(200,ruleOverlaps.status({ready:server.runtimeReady!==false && activeWrites===0 && !['pending','applying','error'].includes(inlineChanges.status().state)}));
      if(key==='GET /api/routes/usage') return send(200,{groups:store.db.prepare('SELECT id,route_id AS routeId,enabled FROM route_groups').all(),devices:store.db.prepare('SELECT id,route_id AS routeId,enabled FROM device_routes').all()});
      if(key==='GET /api/routes/traffic')return send(200,supervisor?.routeTraffic ? supervisor.routeTraffic() : {available:false,groups:{},devices:{}});
      if(key==='GET /api/routes') {await filterPolicy.load();return send(200,{groups:store.routeGroups(),subscriptions:store.adGuardSettings()?.subscriptions || [],adguard:{available:filter?.status?.().state==='running' && typeof filter?.configure==='function',protectionEnabled:store.adGuardSettings()?.protectionEnabled ?? filter?.status?.().protectionEnabled ?? true},devices:store.deviceRoutes(),locals:filterPolicy.localRoutes(),overlapRevision:ruleOverlaps.revision()});}
      if(req.method==='POST' && /^\/api\/routes\/groups\/[\w-]+\/move$/.test(url.pathname)) {try {await inlineChanges.change(async()=>{return filterPolicy.mutate(()=>body.targetId!==undefined?store.placeRouteGroup(url.pathname.split('/')[4],body.targetId,body.placement):store.moveRouteGroup(url.pathname.split('/')[4],body.direction));});return send(200,{ok:true,apply:inlineChanges.status()});}catch(error){return send(400,{error:error.message});}}
      if(key==='POST /api/routes/groups') { try { const group=await routeChange(()=>store.addRouteGroup(body)); return send(201,group); } catch(error) { return send(400,{error:error.message}); } }
      if(req.method==='PUT' && /^\/api\/routes\/groups\/[\w-]+$/.test(url.pathname)) { try { const group=await routeChange(()=>store.updateRouteGroup(url.pathname.split('/').pop(),body)); if(!group) return send(404,{error:"Group not found."}); return send(200,group); } catch(error) { return send(400,{error:error.message}); } }
      if(req.method==='DELETE' && /^\/api\/routes\/groups\/[\w-]+$/.test(url.pathname)) { const ok=await routeChange(()=>store.removeRouteGroup(url.pathname.split('/').pop())); return send(ok?200:404,{ok}); }
      if(key==='POST /api/routes/devices') { try { const device=await routeChange(()=>{const row=store.addDeviceRoute(body);pinDeviceRoute(store,row);return row;}); await clientLeasesApply(store.staticLeases()).catch(error=>console.error('FreedomGate: leases apply failed:', error.message)); return send(201,device); } catch(error) { return send(400,{error:error.message}); } }
      if(key==='POST /api/routes/locals') { if(localRouteLocked(null,body))return send(400,{error:SYSTEM_LOCAL_ERROR});try { return send(201,await routeChange(()=>store.addLocalRoute(body))); } catch(error) { return send(400,{error:error.message}); } }
      if(req.method==='PUT' && /^\/api\/routes\/locals\/[\w-]+$/.test(url.pathname)) { if(localRouteLocked(url.pathname.split('/').pop(),body))return send(400,{error:SYSTEM_LOCAL_ERROR});try { const local=await routeChange(()=>store.updateLocalRoute(url.pathname.split('/').pop(),body)); return local?send(200,local):send(404,{error:"Alias not found."}); } catch(error) { return send(400,{error:error.message}); } }
      if(req.method==='DELETE' && /^\/api\/routes\/locals\/[\w-]+$/.test(url.pathname)) {if(localRouteLocked(url.pathname.split('/').pop()))return send(400,{error:SYSTEM_LOCAL_ERROR});return send(await routeChange(()=>store.removeLocalRoute(url.pathname.split('/').pop()))?200:404,{ok:true});}
      if(req.method==='PUT' && /^\/api\/routes\/devices\/[\w-]+$/.test(url.pathname)) { try { const device=await routeChange(()=>{const row=store.updateDeviceRoute(url.pathname.split('/').pop(),body);if(row)pinDeviceRoute(store,row);return row;}); if(!device) return send(404,{error:"Device not found."}); await clientLeasesApply(store.staticLeases()).catch(error=>console.error('FreedomGate: leases apply failed:', error.message)); return send(200,device); } catch(error) { return send(400,{error:error.message}); } }
      if(req.method==='DELETE' && /^\/api\/routes\/devices\/[\w-]+$/.test(url.pathname)) { const ok=await routeChange(()=>store.removeDeviceRoute(url.pathname.split('/').pop())); return send(ok?200:404,{ok}); }
      if(key==='GET /api/settings') return send(200,store.settings());
      if(key==='PUT /api/settings') return send(200,store.updateSettings(body));
      if(key==='GET /api/dns/adguard'){
        if(!filter?.configuration)return send(503,{error:"AdGuard Home is unavailable."});
        return send(200,await filterPolicy.mutate(async()=>({...await filter.configuration(),subscriptions:store.adGuardSettings()?.subscriptions || []})));
      }
      if(key==='PUT /api/dns/adguard'){
        if(!filter?.configure)return send(503,{error:"AdGuard Home is unavailable."});
        return send(200,await filterPolicy.configureAdGuard(body));
      }
      if(key==='GET /api/diagnostics/dns/providers')return send(200,dnsMatrixCatalog());
      if(key==='GET /api/dns') return send(200,{settings:store.dnsSettings(),resolvers:dnsResolvers,bootstrap:bootstrapResolvers,...dnsRuntimeStatus(supervisor,filter)});
      if(key==='GET /api/network/traffic') return send(200,await collectNetworkTraffic());
      if(key==='GET /api/network') {
        const available=interfaces();
        const stored=store.networkSettings(available);
        const present=setup=>roles[session.role].includes('settings:write') && sectionAllowed(session,'settings','edit') ? setup : {...setup,client:{...setup.client,password:''}};
        const recoveryWarnings=process.platform==='linux' && process.env.FREEDOMGATE_APPLY_NETWORK_ON_START==='1'?networkRecoveryWarnings(await networkStatus({timeout:1500}).catch(()=>null)):[];
        if(!available.length) return send(200,{interfaces:[],setup:present(stored),plan:[],warnings:['No network interfaces were found on this host.']});
        try {
          const setup=validateNetworkSetup(stored,available);
          return send(200,{interfaces:available,setup:present(setup),plan:buildNetworkPlan(setup),warnings:[...(setup.warnings||[]),...recoveryWarnings]});
        } catch(error) {
          return send(200,{interfaces:available,setup:present(stored),plan:[],warnings:[error.message,...recoveryWarnings]});
        }
      }
      if(key==='PUT /api/network')return await inlineChanges.enqueue(()=>{const available=interfaces(),setup=store.updateNetworkSettings(body,available);return send(200,{setup,plan:buildNetworkPlan(setup),interfaces:available});});
      if(key==='POST /api/network/plan') { const setup=validateNetworkSetup(body,interfaces()); return send(200,{setup,plan:buildNetworkPlan(setup)}); }
      if(key==='GET /api/network/status') { try { return send(200,await networkStatus()); } catch(error) { return send(200,{ok:false,error:error.message,unavailable:true}); } }
      if(key==='POST /api/network/apply') {
        return await inlineChanges.enqueue(async()=>{
          const available=interfaces(),setup=validateNetworkSetup(body,available);
          if(setup.transit?.enabled && !store.hasRoute(setup.transit.routeId))throw new NetworkError('Select an existing transit gateway or group.');
          const {result,backupId}=await applyNetworkSettings(store,setup,{interfaces:available,supervisor,networkApply,pauseTransit:networkSuspend,syncDns:()=>filterPolicy.change(()=>{}),backup:()=>backups.create()});
          try{await zapretApply({settings:store.zapretSettings(),strategy:store.zapretSettings().strategy||null});}catch(error){console.error('FreedomGate: zapret apply after network failed:',error.message);}
          return send(200,{setup,plan:buildNetworkPlan(setup),result,backupId});
        });
      }
      if(key==='POST /api/network/stop')return await inlineChanges.enqueue(async()=>{const result=await networkStop();return send(200,{ok:true,result});});
      if(key==='POST /api/system/action') {
        const action=String(body?.action||'');
        eventDetail=action;
        if(!['config','reboot','poweroff'].includes(action)) return send(400,{error:"Unknown action."});
        try { await networkStatus(); } catch(error) { return send(503,{error:"Privileged helper is unavailable."}); }
        send(200,{ok:true});
        setTimeout(()=>{ systemAction(action).catch(()=>{}); },150);
        return;
      }
      if(key==='GET /api/dns/engine'){const result=dnsRuntimeStatus(supervisor,filter),preparation=routePresetPreparation(store);if(preparation.state==='blocked')result.engine={...result.engine,state:'error',error:'Saved domain preset entries are unavailable.',errorCode:preparation.code};return send(200,{...result,routePreparation:preparation});}
      if(key==='PUT /api/dns/resolvers')return await inlineChanges.enqueue(async()=>{
        const {status,data}=await applyDnsSettings(store,{supervisor,filter,save:true,resolverList:body,preserveStopped:true});
        return send(status,data);
      });
      if(key==='PUT /api/dns' || key==='POST /api/dns/apply')return await inlineChanges.enqueue(async()=>{
        const {status,data}=await applyDnsSettings(store,{supervisor,filter,save:req.method==='PUT',input:body});
        return send(status,data);
      });
      if(key==='GET /api/dns/status') {
        const settings=store.dnsSettings();
        return send(200,{statuses:await statusesFor(statusTargets(settings),{refresh:url.searchParams.get('refresh')==='1' && session.role==='admin'})});
      }
      if(req.method==='DELETE' && /^\/api\/profiles\/[\w-]+$/.test(url.pathname)) {try{const removed=await gatewaySubscriptions.removeGateway(url.pathname.split('/').pop());return send(removed?200:404,{ok:true});}catch(error){return send(error.status || 400,{error:error.message});}}
      if(url.pathname.startsWith('/api/')) return send(404,{error:"API method not found."});
      await serveInterface(req,res,url,root);
    } catch(error) {
      if(error.code===TRANSIT_DNS_ERROR)return send(400,{error:error.message,...dnsErrorDetails(error)});
      if(error instanceof HttpError)return send(error.status,{error:error.message,...(['KDF_BUSY','CHANGES_QUEUE_CLOSED'].includes(error.code)?{code:error.code}:{})});
      if(error instanceof AccessPointError)return send(error.status,{error:error.message});
      if(error instanceof AuthError) return send(error.status,{error:error.message});
      if(error instanceof ValidationError) return send(400,{error:error.message});
      if(error instanceof NetworkError) return send(400,{error:error.message});
      if(error instanceof NetworkHelperError) return send(error.unavailable ? 503 : 502,{error:error.message});
      if(error.code==='ENOENT') return send(503,{error:"Build the interface: npm run build"});
      send(400,{error: error.message?.startsWith("Specify") || error.message==="Unknown network topology." ? error.message:"The request could not be completed."});
    } finally {if(bootstrapLocked)setupBootstrap.busy=false;if(countedWrite)activeWrites--;}
  });
  server.checkUpdates=async()=>{
    if(!updateChecksAvailable())return false;
    const result=await checkUpdates();
    if(!result.ok){if(result.status===409)return false;throw Error('Automatic update check is unavailable.');}
    return true;
  };
  server.tickSubscriptions=tickSubscriptions;
  server.accessPoints=accessPoints;
  server.once('close',()=>{clearInterval(journalTimer);clearInterval(blockedTimer);clearInterval(subscriptionTimer);clearInterval(autoTimer);clearInterval(regionTimer);automaticGateways.close();regionalGateways.close();subscriptionRecovery.close();gatewaySubscriptions.close();blockedJournal.stop();});
  server.once('close',()=>{setupManager.close();inlineChanges.close();serviceIcons.close();ruleFavicons.close();ruleOverlaps.close();});
  server.once('close',()=>{clearInterval(telegramTimer);deviceStateMonitor.stop();telegram.stop();clearInterval(trafficHistoryTimer);collectTrafficHistory(true);});
  server.telegram=telegram;
  server.deviceStateMonitor=deviceStateMonitor;
  server.recoverSetup=()=>setupManager.recover();
  server.refreshDomainCatalog=()=>inlineChanges.enqueue(async()=>{if(maintenanceBusy || server.maintenancePending)return;return refreshDomainRouting(store,()=>routeChange(()=>{}));});
  server.cleanup=Promise.resolve();
  server.once('close',()=>{server.cleanup=Promise.allSettled([presetSearch.close(),inlineChanges.close(),automaticGateways.close(),regionalGateways.close(),subscriptionRecovery.close(),accessPoints.close(),gatewayDeployments.close(),gatewaySubscriptions.close()]);});
  return server;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {startRuntime}=await import('./runtime.js');
  useBackgroundDomainCatalog();
  startRuntime(createServer);
}

import {adguardState} from '../lib/adguard-state.js';
import {shouldReloadUpdatedInterface} from '../lib/system-update-interface.js';
import {downloadFraction,downloadActive,downloadLabel} from '../lib/download-progress.js';
import {isReleaseManagedModule} from '../../../shared/module-policy.js';
import {usePolling} from './usePolling.js';
import {ref,computed,watch,onUnmounted} from 'vue';
import {notify} from '../lib/toasts.js';
import {isInteractive} from '../lib/interactions.js';

export function useModuleManagement({api,status,dnsEngine,dnsFilter,tableLoading,can,run,t,active,userId}) {
const zapretRuntime = ref(null), domainCatalog = ref(null);

const moduleActionErrors=ref({}),updateClock=ref(Date.now());
const updateClockTimer=setInterval(()=>{updateClock.value=Date.now();},1000);
onUnmounted(()=>clearInterval(updateClockTimer));
const moduleUpdates=ref([]),moduleServiceError=ref(''),moduleUpdateDialog=ref(null);
const moduleWorking=computed(()=>moduleUpdates.value.some(row=>['checking','downloading','verifying','installing','restarting'].includes(row.state)));
const releaseManaged=id=>id!=='system' && isReleaseManagedModule(id);
const updateFor=id=>moduleUpdates.value.find(row=>row.id===id);
const moduleStateLabels={checking:'Проверка обновления…',available:'Доступно обновление',downloading:'Загрузка обновления…',verifying:'Проверка файлов…',installing:'Установка обновления…',restarting:'Перезапуск службы…',error:"Update failed"};
function moduleVersionError(row){
 if(releaseManaged(row.id))return '';
 const update=updateFor(row.id),local=update?.installation;
 if(moduleProgress(row)>=0)return '';
 if(moduleActionErrors.value[row.id])return moduleActionErrors.value[row.id];
 if(local?.state==='missing')return 'Module files were not found. Check for updates to install the module.';
 if(local?.state==='damaged')return 'Module files are incomplete or damaged. Install a verified update to repair the module.';
 if(local?.state==='unknown')return 'Local module files could not be checked.';
 if(local?.state==='present' && update.state==='error' && update.operation==='check')return 'Installed module files are present. The update check did not change them.';
 return update?.error;
}
function moduleVersionNote(row){if(componentFor(row.id))return '';if(row.id==='system' && updateFor('system')?.supported===false)return t('System updates require a native Linux installation. Rebuild the Docker image externally.');if(releaseManaged(row.id))return ''; if(moduleActionErrors.value[row.id])return t('Update failed');const update=updateFor(row.id);if(update?.state==='error' && update.operation==='check')return t('Could not check for updates.');return moduleStateLabels[update?.state]?t(moduleStateLabels[update.state])+(update.state==='available' && update.candidate?.version?' · '+(row.id==='system'?update.candidate.version.slice(0,7):update.candidate.version):''):'';}
const systemStageLabels={source:'Downloading application source',archive:'Checking source archive',updater:'Preparing update coordinator',cache:'Checking installed modules',torDownload:'Downloading Tor through a gateway',dependencies:'Preparing system dependencies',runtime:'Preparing build tools',reuse:'Checking module reuse',tor:'Preparing Tor / Snowflake',lantern:'Preparing Lantern',geph:'Preparing Geph',outline:'Preparing Outline',backup:'Creating an installation backup',web:'Building the web interface',frp:'Preparing FRP',modules:'Preparing mihomo, Xray, AdGuard and zapret',package:'Preparing the new release',activate:'Activating the new release',restart:'Restarting services',health:'Checking system readiness'};
function componentFor(id){const system=updateFor('system');return id!=='system'&&['downloading','verifying','installing','restarting'].includes(system?.state)?system.components?.[id]:null;}
function moduleProgress(row){const component=componentFor(row.id),update=updateFor(row.id);if(component){const fraction=component.stage==='downloading'?downloadFraction(component.download):null;return Math.max(component.progress??0,fraction===null?0:10+fraction*50);}if(!['downloading','verifying','installing','restarting'].includes(update?.state))return -1;if(row.id==='system'&&Number.isFinite(update.progress)){const fraction=update.download?.state!=='failed'?downloadFraction(update.download):null;return Math.min(99,update.progress+(fraction===null?0:fraction*3));}const fraction=downloadFraction(update.download);return update.state==='downloading'?(fraction===null?0:fraction*70):{verifying:75,installing:85,restarting:95}[update.state];}
function moduleIndeterminate(row){const component=componentFor(row.id),update=component||updateFor(row.id);if(component?.stage==='building')return true;return !!(update && (component?['downloading','building'].includes(component.stage):update.state==='downloading' || row.id==='system' && downloadActive(update.download)) && downloadActive(update.download) && downloadFraction(update.download)===null);}

const readyStageLabels={source:'Downloading installation package',archive:'Checking installation package',runtime:'Preparing runtime',web:'Installing web interface'};
const componentStageLabels={checking:'Checking module files',downloading:'Downloading component',building:'Building component',extracting:'Extracting component',verifying:'Checking component',packaging:'Packaging component',reuse:'Using verified installed files',complete:'Component is ready'};
function moduleProgressDetail(row){
 const component=componentFor(row.id),update=component||updateFor(row.id);
 if(moduleProgress(row)<0 || !component && row.id!=='system' && !update.download)return '';
 const downloading=component?component.stage==='downloading' || component.stage==='building' && downloadActive(component.download):update.state==='downloading' || row.id==='system' && downloadActive(update.download);
 const transfer=downloading?downloadLabel(update.download,updateClock.value,t):'';
 const moduleStages=['torDownload','tor','lantern','geph','outline','frp','modules'];
 const label=component?t(componentStageLabels[component.stage]||'Preparing components'):row.id==='system'?t(moduleStages.includes(update.stage)?'Preparing components':(update.candidate?.channel==='release'?readyStageLabels[update.stage]:null)||systemStageLabels[update.stage]||moduleStateLabels[update.state]):'';
 const path=downloading?(component?.download?.downloadPath || component?.downloadPath):null;
 const route=path?t(path==='direct'?'Direct download':'Download through a gateway'):'';
 const elapsed=Math.max(0,Math.floor(((component?.finishedAt || updateClock.value)-(update.startedAt||update.download?.startedAt||updateClock.value))/1000));
 return [moduleIndeterminate(row)?'':Math.round(moduleProgress(row))+'%',transfer,label,route,component && ['reuse','complete'].includes(component.stage) && !component.finishedAt?'':Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0')].filter(Boolean).join(' · ');
}

function moduleStatus(row){return row.status;}

const moduleRows = computed(() => {
  const catalogLoaded=domainCatalog.value && (domainCatalog.value.loaded ?? Boolean(domainCatalog.value.updatedAt));
  const versions = {...status.value?.moduleVersions,...Object.fromEntries(moduleUpdates.value.map(row=>[row.id,row.current]))};
  const label = state => ['running','ready','active'].includes(state) ? t('Работает') : state === 'stopped' ? t('Остановлен') : ['error','failed'].includes(state) ? t("Failed") : state === 'unavailable' ? t('Не установлен') : state==='connecting'?t('Подключение'):state==='waiting'?t('Waiting before retrying Tor.'):t('Неизвестно');
  const torStates=Object.values(dnsEngine.value?.tor || {}).map(row=>row.state);
  const torState=dnsEngine.value?.tor==null?'unknown':['unavailable','failed','connecting','waiting','ready'].find(state=>torStates.includes(state)) || 'stopped';

  const rows=[{
    id: 'system',
    name: t('Система (ядро)'),
    version: updateFor('system')?.current && updateFor('system').current!=='—'?updateFor('system').current:status.value?.version || '—',
    status: t('Работает')
  }, {
    id: 'mihomo',
    name: 'mihomo',
    version: versions.mihomo || '—',
    status: label(dnsEngine.value?.state)
  }, {
    id: 'xray',
    name: 'xray',
    version: versions.xray || '—',
    status: label(dnsEngine.value?.xray?.state)
  }, {
    id: 'outline',
    name: 'Shadowsocks Outline SDK',
    version: versions.outline || '—',
    status: label(dnsEngine.value?.ssRelay?.state)
  }, {
    id: 'zapret',
    name: 'zapret2',
    version: versions.zapret || '—',
    status: !zapretRuntime.value?.ok ? t('Неизвестно') : zapretRuntime.value.running && zapretRuntime.value.nftables ? t('Работает') : zapretRuntime.value.running ? t("Failed") : t('Остановлен')
  }, {
    id: 'adguard',
    name: 'adguard',
    version: versions.adguard || '—',
    status: adguardState(dnsFilter.value)==='disabled'?t('Отключено'):label(adguardState(dnsFilter.value))
  }, {
    id:'geph',name:'Geph',version:versions.geph || '—',status:label(dnsEngine.value?.gephInstalled===false?'unavailable':Object.values(dnsEngine.value?.geph || {}).map(row=>row.state).find(state=>['error','connecting','running'].includes(state)) || 'stopped')
  }, {
    id:'lantern',name:'Lantern',version:versions.lantern || '—',status:label(dnsEngine.value?.lanternInstalled===false?'unavailable':Object.values(dnsEngine.value?.lantern || {}).map(row=>row.state).find(state=>['error','connecting','running'].includes(state)) || 'stopped')
  }, {
    id:'tor',
    name:'Tor / Snowflake',
    version:versions.tor || '—',
    status:label(dnsEngine.value?.torInstalled===false?'unavailable':torState)
  }, {
    id:'frp',
    name:'frp',
    version:versions.frp || '—',
    status:label(updateFor('frp')?.runtimeState)
  }, {
    id: 'domain-lists',
    name: t('Пресеты доменов'),
    version: catalogLoaded?(domainCatalog.value?.ref?.slice(0,7) || versions['domain-lists'] || '—'):'—',
    status: !domainCatalog.value ? t('Неизвестно') : catalogLoaded ? t('Работает') : t('Не загружен')
  }, {
    id:'cdn-ranges',name:t('Cloudflare IP ranges'),version:versions['cdn-ranges'] || '—',status:!updateFor('cdn-ranges')?t('Неизвестно'):t(updateFor('cdn-ranges').loaded?'Работает':'Не загружен')
  }, {
    id:'diagnostic-blocklist',
    name:t('Diagnostic domain list')+' · Re:filter',
    version:versions['diagnostic-blocklist'] || '—',
    status:!updateFor('diagnostic-blocklist')?t('Неизвестно'):t(updateFor('diagnostic-blocklist').loaded?'Работает':'Не загружен')
  }];
  const system=updateFor('system');if(['downloading','verifying','installing','restarting'].includes(system?.state))for(const [id,component] of Object.entries(system.components||{})){if(!rows.some(row=>row.id===id))rows.push({id,name:component.name || id,version:'—',status:t('Не установлен'),pendingInstall:true});}
  return rows.map(row=>{const local=updateFor(row.id)?.installation;return local?{...row,version:local.state==='present'?local.version:'—'}:row;});
});

async function setSystemChannel(channel){delete moduleActionErrors.value.system;try{await api('modules',{method:'POST',body:JSON.stringify({op:'check',id:'system',channel})});await loadModuleStatus();return true;}catch(error){moduleActionErrors.value.system=error.message;return false;}}
function moduleActions(module) {
  if(module.pendingInstall || releaseManaged(module.id) || module.id==='system' && !updateFor('system')?.supported)return [];
  const update=updateFor(module.id);
  return [{value:'check',label:t('Проверить обновление'),disabled:moduleWorking.value || !can('users:write')},...(update?.state==='available' && update.supported?[{value:'update',label:t('Обновить'),disabled:moduleWorking.value || !can('users:write')}]:[])];
}
async function checkUpdates(id,scope) {
  if(typeof id==='string')delete moduleActionErrors.value[id];
  try{
    await api('modules',{method:'POST',body:JSON.stringify({op:'check',...(typeof id==='string'?{id}:{}),...(scope?{scope}:{})})});
    await loadModuleStatus();return true;
  }catch(error){if(typeof id==='string')moduleActionErrors.value[id]=error.message;else moduleServiceError.value=error.message;return false;}
}
async function onModuleAction(module,value){
  if(value==='check')return checkUpdates(module.id);
  if(value==='update'){moduleUpdateDialog.value=module;return;}
  if(value==='catalog')return run(async()=>{await api('domain-lists/update',{method:'POST',body:'{}'});await loadModuleStatus();notify(t('Каталог обновлён'),'success');});
}
async function installModule(){
 const module=moduleUpdateDialog.value,update=updateFor(module.id);delete moduleActionErrors.value[module.id];
 try{await api('modules',{method:'POST',body:JSON.stringify({op:'update',id:module.id,version:update.candidate.version})});moduleUpdateDialog.value=null;await loadModuleStatus();}
 catch(error){moduleActionErrors.value[module.id]=error.message;moduleUpdateDialog.value=null;}
}
function onModuleRow(module,event){if(isInteractive(event))return;const action=moduleActions(module).find(action=>!action.disabled);if(action)onModuleAction(module,action.value);}

let moduleStatusRequest=0,loadedSystemVersion=null;
async function loadModuleStatus(signal) {
  const request=++moduleStatusRequest,identity=userId();
  const current=()=>request===moduleStatusRequest && identity===userId();
  const settle=async(path,onData,onError)=>{
    try{const data=await api(path,{signal});if(current())onData(data);}
    catch(error){if(current())onError(error);}
  };
  await Promise.all([
    settle('zapret/status',data=>{zapretRuntime.value=data;},()=>{zapretRuntime.value=null;}),
    settle('domain-lists',data=>{domainCatalog.value=data;},()=>{domainCatalog.value=null;}),
    settle('modules',data=>{
      tableLoading.value.modules=false;
      const next=Array.isArray(data.modules)?data.modules:[];
      const system=next.find(row=>row.id==='system');
      if(shouldReloadUpdatedInterface(loadedSystemVersion,system) && active()){location.reload();return;}
      if(!loadedSystemVersion && system?.current && system.current!=='—')loadedSystemVersion=system.current;
      moduleUpdates.value=next.filter(row=>!releaseManaged(row.id));moduleServiceError.value='';
    },error=>{tableLoading.value.modules=false;moduleServiceError.value=error.message;})
  ]);
}

usePolling(()=>userId() && (moduleWorking.value || active())?userId():null,{
 interval:2000,
 request:signal=>loadModuleStatus(signal),
 onData:()=>{},
 onReset:()=>{moduleStatusRequest++;}
});
onUnmounted(()=>{moduleStatusRequest++;});

function reset(){
 moduleStatusRequest++;
 zapretRuntime.value=null;domainCatalog.value=null;moduleUpdates.value=[];loadedSystemVersion=null;
 moduleServiceError.value='';moduleUpdateDialog.value=null;moduleActionErrors.value={};
}
watch(userId,reset);
return {setSystemChannel,moduleIndeterminate,moduleProgressDetail,moduleProgress,moduleRows,moduleServiceError,moduleWorking,moduleUpdateDialog,updateFor,moduleStatus,moduleVersionNote,moduleVersionError,moduleActions,checkUpdates,onModuleAction,onModuleRow,installModule,loadModuleStatus,reset};
}

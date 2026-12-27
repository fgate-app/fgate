import {createUpdateStateWriter} from './system-update-state.js';
import {recordInstalledRelease} from './system-release.js';
import {installHealth,managedHttpAddress,waitForInstallHealth} from '../scripts/install-health.mjs';
import {verifiedResource} from './verified-resource.js';
// Runs in a separate systemd unit so restarting the application/helper cannot
// terminate the update. No user-provided commands or repository URLs are used.
import {readFile,writeFile,rm,mkdir,cp,realpath} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {createResourceFetch} from './resource-fetch.js';
import {installerProgress,componentProgress,systemUpdatePatch} from './system-update-progress.js';
import {startInstallerNetwork} from './installer-network.js';
import {sourceCommit} from './system-updates.js';
const exec=promisify(execFile);
export async function runSystemUpdate({work,execute=exec,healthFetch=fetch,healthAddress=managedHttpAddress,healthTimeoutMs=120000,healthIntervalMs=1000,release='/opt/freedomgate/current',prepare=true,prepareModules=prepareSystemModules,transaction=new URL('../scripts/install-transaction.py',import.meta.url).pathname}={}){
const state=dirname(work),source=join(work,'source');
const writeState=createUpdateStateWriter(join(state,'system.json'),{work});
const set=patch=>writeState(row=>systemUpdatePatch(row,patch));
let backup,originalRelease,network,progressWrites=Promise.resolve(),activeModule='system',activationProof='';
function progress(line){const module=componentProgress(line);if(module?.id==='system'){progressWrites=progressWrites.then(()=>set({download:module.download})).catch(()=>{});return;}if(module){if(module.stage)activeModule=['reuse','complete'].includes(module.stage)?'system':module.id;progressWrites=progressWrites.then(()=>set({module})).catch(()=>{});return;}const patch=installerProgress(line);if(patch){activeModule='system';progressWrites=progressWrites.then(()=>set(patch)).catch(()=>{});}else if(/^FG_UPDATE_ACTION (reuse|download|build)$/.test(line))progressWrites=progressWrites.then(()=>set({action:line.split(' ')[1]})).catch(()=>{});}
try{
 const job=JSON.parse(await readFile(join(work,'job.json'),'utf8'));sourceCommit(job.commit);
 const result=await execute('python3',[transaction,'snapshot'],{timeout:30000});backup=result.stdout.trim();
 await set({state:'installing',backup,error:null});
 originalRelease=await realpath(release);
 // The coordinator and network adapter survive both application restarts.
 network=await startInstallerNetwork({gateways:job.gateways||[],progressForResource:()=>{const id=activeModule;return download=>{progressWrites=progressWrites.then(()=>set(id==='system'?{download}:{module:{id,download}})).catch(()=>{});};}});
 async function install(phase){
  const pending=execute('sh',[join(source,'install.sh')],{cwd:source,timeout:2*60*60*1000,maxBuffer:8*1024*1024,env:{...process.env,...network.environment,DEBIAN_FRONTEND:'noninteractive',FREEDOMGATE_INSTALL_CHANNEL:job.channel||'alpha',FREEDOMGATE_DEFER_RETENTION:'1',FREEDOMGATE_INSTALL_PHASE:phase,FREEDOMGATE_ACTIVATION_PROOF:phase==='full'?activationProof:'',FREEDOMGATE_ROLLBACK_RELEASE:originalRelease,FREEDOMGATE_UPDATER_COMMIT:job.commit,FREEDOMGATE_REUSE_RELEASE:originalRelease,FREEDOMGATE_RESOURCE_JOB:join(work,'job.json'),FREEDOMGATE_RESOURCE_NODE:process.execPath,FREEDOMGATE_RESOURCE_SCRIPT:new URL('../scripts/fetch-update-resource.mjs',import.meta.url).pathname}});
  let pendingLine='';pending.child?.stdout?.on('data',chunk=>{pendingLine+=chunk.toString();let end;while((end=pendingLine.indexOf('\n'))>=0){progress(pendingLine.slice(0,end).trim());pendingLine=pendingLine.slice(end+1);}if(pendingLine.length>8192)pendingLine='';});
  const installation=await pending;await progressWrites;
  await writeFile(join(backup,'web-update-'+phase+'.log'),installation.stdout+'\n'+installation.stderr,{mode:0o600});
  const reused=phase==='full' && installation.stdout.split(/\r?\n/).includes('FG_UPDATE_RESTART skipped');
  await set({state:reused?'installing':'restarting',stage:'health',stageStartedAt:Date.now()});
  if(!await waitForInstallHealth({check:()=>installHealth({address:healthAddress,fetchImpl:healthFetch}),timeoutMs:healthTimeoutMs,intervalMs:healthIntervalMs}))throw Error('Readiness failed');
 }
 await set({phase:'core',state:'installing',progress:8});
 await install('core');
 await set({phase:'modules',state:'installing',progress:45,stage:'cache',stageStartedAt:Date.now(),coreVersion:job.commit});
 const proof=join(work,'activation-proof.json');
 try{await rm(proof,{force:true});await execute('python3',[join(source,'scripts/update-activation.py'),'capture','--proof',proof,'--commit',job.commit],{timeout:120000});activationProof=proof;}
 catch{await rm(proof,{force:true}).catch(()=>{});console.error('FreedomGate: final activation reuse could not be verified; normal activation will be used.');}
 // Module preparation and proof capture must not advertise completion or
 // release the original rollback before the final readiness check.
 if(prepare && job.channel!=='release')await prepareModules({source,release:originalRelease,execute,gateways:job.gateways||[],downloadCache:join(state,'downloads'),progress:async patch=>{const detail={...patch};delete detail.progress;await set(detail);}});
 await install('full');
 recordInstalledRelease(release,job.commit);
 await set({state:'updated',phase:'complete',stage:'complete',progress:100,installedVersion:job.commit,updatedAt:Date.now(),error:null,work:null});
 // Cleanup follows both installer and outer readiness, after the update is committed.
 try{await execute('python3',[join(release,'scripts/release-retention.py'),'--mark-ready','--previous',originalRelease,'--backup',backup],{timeout:30000});await execute('python3',[join(release,'scripts/release-retention.py'),'--apply','--prune-snapshots'],{timeout:120000});}catch{console.error('FreedomGate: release cleanup deferred after successful update.');}
}catch(error){
 await progressWrites.catch(()=>{});
 if(backup)await writeFile(join(backup,'web-update.log'),String(error.stdout||'')+'\n'+String(error.stderr||error.message||'Update failed'),{mode:0o600}).catch(()=>{});
 let rollback=true;
 if(backup)try{await execute('python3',[transaction,'restore',backup,'--restart'],{timeout:180000});}catch{rollback=false;}
 await set({state:'error',error:['Tor download requires a working gateway.','Could not download Tor directly or through the available gateways.'].includes(error.message)?error.message:rollback?'System update failed. The previous application version has been restored.':'System update failed. Could not restore freedomgate.service. Check the system journal.',work:null});
}finally{await network?.close();await rm(work,{recursive:true,force:true});}

}

export async function prepareSystemModules({source,release,execute=exec,gateways=[],progress=async()=>{},fetchImpl,downloadCache}={}){
 const platform='linux-'+(process.arch==='x64'?'amd64':process.arch);
 await progress({stage:'cache',progress:6,stageStartedAt:Date.now(),action:null});
 const copied=await execute('python3',[new URL('../scripts/reuse-release-modules.py',import.meta.url).pathname,'--source',release,'--target',source,'--platform',platform],{timeout:120000});
 try{for(const id of JSON.parse(copied.stdout).reused||[])await progress({module:{id:id.startsWith('frp-')?'frp':id,stage:'reuse',progress:100}});}catch{}
 const lock=JSON.parse(await readFile(join(source,'packaging/tor.lock.json'),'utf8'));const folder=join(source,'server/tor/bin',platform,lock.version);
 if(existsSync(join(folder,'tor/tor')))return;
 await progress({stage:'torDownload',progress:7,stageStartedAt:Date.now(),action:'download'});
 await progress({module:{id:'tor',stage:'downloading',progress:20}});
 const asset=lock.platforms[platform],get=fetchImpl||createResourceFetch({gateways:()=>gateways});
 let bytes,transferWrites=Promise.resolve();
 try{bytes=await verifiedResource(get,{url:lock.source+asset.asset,sha256:asset.sha256,size:null},{cacheDirectory:downloadCache,onProgress:download=>{transferWrites=transferWrites.then(()=>progress({module:{id:'tor',download}}));}});}catch{throw Error('Could not download Tor directly or through the available gateways.');}finally{await transferWrites;}
 await progress({module:{id:'tor',stage:'verifying',progress:60}});
 const cache=join(source,'.update-tor');await mkdir(join(cache,'tor',lock.version),{recursive:true});await writeFile(join(cache,'tor',lock.version,'bundle.tar.gz'),bytes,{mode:0o600});
 await execute('python3',[join(source,'scripts/fetch-tor.py'),'--platform',platform,'--output',cache],{timeout:120000});
 await mkdir(join(source,'server/tor/bin',platform),{recursive:true});await cp(join(cache,'tor',lock.version),folder,{recursive:true});
}

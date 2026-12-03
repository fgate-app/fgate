import {existsSync} from 'node:fs';
const jobReady=source=>existsSync(join(source,'packaging/prebuilt/kit.json'));
import {readFile,mkdir,cp,access,writeFile,rm} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readSystemRelease} from './system-release.js';
const run=promisify(execFile);
export const updateWorkPattern=/^\/opt\/freedomgate\/module-updates\/system-work-[a-f0-9-]+$/;

// Prepare an independent, verified coordinator before touching application modules.
export async function ensureUpdateNode(source,{execute=run,base='/opt/freedomgate',platform='linux-'+(process.arch==='x64'?'amd64':process.arch),environment=process.env}={}){
 const lock=JSON.parse(await readFile(join(source,'packaging/runtime.lock.json'),'utf8')).node;
 if(!lock.platforms?.[platform] || !/^[0-9.]+$/.test(lock.version))throw Error('The target updater runtime is unsupported.');
 const nodeRoot=join(base,'runtime','node-'+lock.version+'-'+platform.split('-')[1]),node=join(nodeRoot,'bin/node');
 try{await access(node);}catch{if(jobReady(source)) {await mkdir(dirname(node),{recursive:true});await cp(join(source,'packaging/prebuilt/runtime/bin/node'),node);}else await execute('python3',[join(source,'scripts/fetch-runtime.py'),'node','--platform',platform,'--output',nodeRoot],{timeout:600000,env:environment});}
 const version=await execute(node,['--version'],{timeout:10000});if(version.stdout.trim()!=='v'+lock.version)throw Error('The target updater runtime version does not match.');
 return node;
}
export async function prepareUpdateRuntime(work,{execute=run,base='/opt/freedomgate',platform='linux-'+(process.arch==='x64'?'amd64':process.arch),legacyPid=0,prepareNode=true}={}){
 if(legacyPid!==0 && (!Number.isSafeInteger(legacyPid)||legacyPid<2))throw Error('Invalid legacy updater identity.');
 const source=join(work,'source'),job=JSON.parse(await readFile(join(work,'job.json'),'utf8')),release=readSystemRelease(source);
 if(!/^[a-f0-9]{40}$/.test(job.commit) || release?.commit!==job.commit || release.localChanges)throw Error('The update source revision does not match the requested update.');
 await execute('python3',[join(source,'scripts/package-tree.py'),'--source',source,'--verify','--inputs-only'],{timeout:60000});
 const lock=JSON.parse(await readFile(join(source,'packaging/runtime.lock.json'),'utf8')).node;
 if(!lock.platforms?.[platform] || !/^[0-9.]+$/.test(lock.version))throw Error('The target updater runtime is unsupported.');
 const node=join(base,'runtime','node-'+lock.version+'-'+platform.split('-')[1],'bin/node');
 if(prepareNode)await ensureUpdateNode(source,{execute,base,platform});
 const root=join(dirname(work),'updater-'+basename(work).replace(/^system-work-/,''));await mkdir(root,{recursive:true,mode:0o700});
 try{
  for(const name of ['server','shared','scripts','packaging'])await cp(join(source,name),join(root,name),{recursive:true,filter:path=>!['bin','prebuilt','node_modules','__pycache__'].includes(basename(path))});
  await cp(join(source,'package.json'),join(root,'package.json'));
  await writeFile(join(root,'updater.json'),JSON.stringify({work,commit:job.commit,legacyPid,base,platform}),{mode:0o600});
 }catch(error){await rm(root,{recursive:true,force:true});throw error;}
 return {node,bootstrapNode:process.execPath,starter:join(root,'scripts/update-start.mjs'),worker:join(root,'scripts/update-coordinator.mjs'),cleanup:join(root,'scripts/update-cleanup.mjs'),root};
}

export function coordinatorArguments(runtime,work,{legacy=false}={}){
 return ['--unit='+ (legacy?'freedomgate-update-runtime':'freedomgate-update'),'--collect','--property=Type=exec','--property=RuntimeMaxSec=10800','--property=TimeoutStopSec=240','--property=ExecStopPost='+(runtime.bootstrapNode||runtime.node)+' '+runtime.cleanup,runtime.bootstrapNode||runtime.node,runtime.starter||runtime.worker,work];
}

export function isLegacyUpdater(command,work){
 return Array.isArray(command) && command.length===3 && basename(command[0])==='node' && command[1].endsWith('/scripts/system-update-worker.mjs') && command[2]===work;
}

const procCommand=async pid=>(await readFile('/proc/'+pid+'/cmdline','utf8')).split('\0').filter(Boolean);
export async function freezeLegacyUpdater({legacyPid,work},{execute=run,readCommand=procCommand,signal=(pid,value)=>process.kill(pid,value)}={}){
 if(!legacyPid)return;
 const current=await execute('systemctl',['show','freedomgate-update.service','--property=MainPID','--value']);
 if(Number(current.stdout.trim())!==legacyPid || !isLegacyUpdater(await readCommand(legacyPid),work))throw Error('The legacy updater identity changed.');
 signal(legacyPid,'SIGSTOP');
}
export async function stopLegacyUpdater({legacyPid,work},{execute=run,readCommand=procCommand,signal=(pid,value)=>process.kill(pid,value)}={}){
 if(!legacyPid)return false;
 let current,args;
 try{current=await execute('systemctl',['show','freedomgate-update.service','--property=MainPID','--value']);args=await readCommand(legacyPid);}catch{return false;}
 if(Number(current.stdout.trim())!==legacyPid || !isLegacyUpdater(args,work))return false;
 try{await execute('systemctl',['kill','--signal=SIGKILL','freedomgate-update.service']);}catch{try{signal(legacyPid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}}
 return true;
}

import {readFile,writeFile,rename} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {ensureUpdateNode,freezeLegacyUpdater,updateWorkPattern} from '../server/update-runtime.js';
import {startInstallerNetwork} from '../server/installer-network.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),metadata=JSON.parse(await readFile(join(root,'updater.json'),'utf8')),work=process.argv[2];
if(metadata.work!==work || !updateWorkPattern.test(work||''))throw Error('Invalid updater bootstrap workspace.');
let network,writes=Promise.resolve();const state=join(dirname(work),'system.json');
async function progress(download){const row=JSON.parse(await readFile(state,'utf8'));await writeFile(state+'.bootstrap.next',JSON.stringify({...row,stage:'updater',progress:6,download}),{mode:0o644});await rename(state+'.bootstrap.next',state);}
try{
 await freezeLegacyUpdater(metadata);
 const job=JSON.parse(await readFile(join(work,'job.json'),'utf8'));
 network=await startInstallerNetwork({gateways:job.gateways||[],onProgress:value=>{writes=writes.then(()=>progress(value));}});
 const node=await ensureUpdateNode(root,{base:metadata.base,platform:metadata.platform,environment:{...process.env,...network.environment,FREEDOMGATE_RESOURCE_JOB:join(work,'job.json'),FREEDOMGATE_RESOURCE_NODE:process.execPath,FREEDOMGATE_RESOURCE_SCRIPT:join(root,'scripts/fetch-update-resource.mjs')}});
 await writes;await network.close();network=null;
 const child=spawn(node,[join(root,'scripts/update-coordinator.mjs'),work],{stdio:'inherit'});
 process.exitCode=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code??1));});
}catch{
 await writes.catch(()=>{});const row=JSON.parse(await readFile(state,'utf8'));await writeFile(state+'.bootstrap.next',JSON.stringify({...row,state:'error',error:'Could not prepare the target updater runtime.'}),{mode:0o644});await rename(state+'.bootstrap.next',state);process.exitCode=1;
}finally{await network?.close();}

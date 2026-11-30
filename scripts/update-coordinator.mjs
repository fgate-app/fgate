import {readFile,writeFile,rename} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {freezeLegacyUpdater,updateWorkPattern} from '../server/update-runtime.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),work=process.argv[2];
if(!updateWorkPattern.test(work||''))throw Error('Invalid system update workspace.');
const metadata=JSON.parse(await readFile(join(root,'updater.json'),'utf8'));
if(metadata.work!==work)throw Error('The prepared updater workspace does not match.');
try{
 await freezeLegacyUpdater(metadata);
 const {runSystemUpdate}=await import('../server/system-update-job.js');
 await runSystemUpdate({work});
}catch{
 const path=join(dirname(work),'system.json'),row=JSON.parse(await readFile(path,'utf8'));
 await writeFile(path+'.coordinator.next',JSON.stringify({...row,state:'error',error:'Could not start the target update coordinator.'}),{mode:0o644});await rename(path+'.coordinator.next',path);process.exitCode=1;
}

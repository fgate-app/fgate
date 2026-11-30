import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createUpdateStateWriter} from '../server/system-update-state.js';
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
 await createUpdateStateWriter(join(dirname(work),'system.json'),{work})({state:'error',error:'Could not start the target update coordinator.'});process.exitCode=1;
}

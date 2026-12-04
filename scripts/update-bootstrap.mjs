import {readFile,access} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {prepareUpdateRuntime,coordinatorArguments,isLegacyUpdater,updateWorkPattern} from '../server/update-runtime.js';
const source=resolve(process.argv[2]),work=dirname(source),execute=promisify(execFile);
if(updateWorkPattern.test(work)){
 const job=JSON.parse(await readFile(work+'/job.json','utf8'));
 if(process.env.FREEDOMGATE_UPDATER_COMMIT!==job.commit){
  const result=await execute('systemctl',['show','freedomgate-update.service','--property=MainPID','--value']);const pid=Number(result.stdout.trim());
  if(!Number.isSafeInteger(pid)||pid<2)throw Error('The legacy updater is not running.');
  const args=(await readFile('/proc/'+pid+'/cmdline','utf8')).split('\0').filter(Boolean);
  if(!isLegacyUpdater(args,work))throw Error('The legacy updater identity does not match.');
  try{await access(source+'/release-manifest.json');}catch(error){if(error.code!=='ENOENT')throw error;await execute('python3',[source+'/scripts/verify-legacy-update.py',work],{timeout:120000});}
  const runtime=await prepareUpdateRuntime(work,{legacyPid:pid,prepareNode:false});
  await execute('systemd-run',coordinatorArguments(runtime,work,{legacy:true}),{timeout:15000});
  // The independent coordinator freezes the old timer. Its ExecStopPost reaps
  // this compatibility parent even if the new coordinator crashes.
  await new Promise(()=>{setInterval(()=>{},60000);});
 }
}

import {readFile,rm} from 'node:fs/promises';
import {dirname,join,basename,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {recoverInterruptedUpdate} from './system-update-recovery.js';
import {stopLegacyUpdater} from './update-runtime.js';
import {createUpdateStateWriter} from './system-update-state.js';

function ownedWorkspace(root,metadata){
 const parent=join(resolve(metadata.base || '/opt/freedomgate'),'module-updates'),name=basename(metadata.work || '');
 return /^system-work-[a-f0-9-]+$/.test(name) && dirname(resolve(metadata.work))===parent && resolve(root)===join(parent,'updater-'+name.slice('system-work-'.length));
}

export async function finishUpdateRuntime({root,metadata,execute=promisify(execFile),read=readFile,remove=rm,stopLegacy=stopLegacyUpdater}={}){
 try{
  const file=join(dirname(metadata.work),'system.json'),row=JSON.parse(await read(file,'utf8'));
  const patch=await recoverInterruptedUpdate(row,{work:metadata.work,execute,transaction:join(root,'scripts/install-transaction.py')});
  if(patch)await createUpdateStateWriter(file,{work:metadata.work})(patch);
 }finally{
  // Even a missing/corrupt state file must not leave the old timer suspended.
  // Preserve the runtime metadata if validated process cleanup itself fails.
  await stopLegacy(metadata,{execute});
  if(ownedWorkspace(root,metadata))await remove(metadata.work,{recursive:true,force:true});
  await remove(root,{recursive:true,force:true});
 }
}

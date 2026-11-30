import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {recoverInterruptedUpdate} from '../server/system-update-recovery.js';
import {stopLegacyUpdater,updateWorkPattern} from '../server/update-runtime.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),metadata=JSON.parse(await readFile(join(root,'updater.json'),'utf8'));
if(!updateWorkPattern.test(metadata.work||''))throw Error('Invalid updater cleanup workspace.');
const path=join(dirname(metadata.work),'system.json');
const row=JSON.parse(await readFile(path,'utf8'));
const patch=await recoverInterruptedUpdate(row,{work:metadata.work,execute:promisify(execFile),transaction:join(root,'scripts/install-transaction.py')});
if(patch){await writeFile(path+'.cleanup.next',JSON.stringify({...row,...patch}),{mode:0o644});await rename(path+'.cleanup.next',path);}
await stopLegacyUpdater(metadata);
await rm(root,{recursive:true,force:true});

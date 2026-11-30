import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stopLegacyUpdater,updateWorkPattern} from '../server/update-runtime.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),metadata=JSON.parse(await readFile(join(root,'updater.json'),'utf8'));
if(!updateWorkPattern.test(metadata.work||''))throw Error('Invalid updater cleanup workspace.');
const path=join(dirname(metadata.work),'system.json');
const row=JSON.parse(await readFile(path,'utf8'));
if(row.work===metadata.work && ['installing','restarting','verifying'].includes(row.state)){
 await writeFile(path+'.cleanup.next',JSON.stringify({...row,state:'error',error:'System update was interrupted. Check the installed version before retrying.'}),{mode:0o644});await rename(path+'.cleanup.next',path);
}
await stopLegacyUpdater(metadata);
await rm(root,{recursive:true,force:true});

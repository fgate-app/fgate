import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {finishUpdateRuntime} from '../server/system-update-cleanup.js';
import {updateWorkPattern} from '../server/update-runtime.js';
const root=dirname(dirname(fileURLToPath(import.meta.url))),metadata=JSON.parse(await readFile(join(root,'updater.json'),'utf8'));
if(!updateWorkPattern.test(metadata.work||''))throw Error('Invalid updater cleanup workspace.');
await finishUpdateRuntime({root,metadata});

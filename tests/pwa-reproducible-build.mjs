// Two independent clean output directories and fresh Vite processes. No runtime
// state, server configuration, API or installed release is modified.
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),folder=mkdtempSync(join(tmpdir(),'fg-pwa-repro-'));
const filesAt=root=>readdirSync(root,{withFileTypes:true}).flatMap(entry=>entry.name==='.DS_Store'?[]:entry.isDirectory()?filesAt(join(root,entry.name)).map(name=>entry.name+'/'+name):[entry.name]).sort();
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
try{
 const results=[];
 for(const name of ['first','second']){
  const out=join(folder,name);
  execFileSync(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'build','--config',join(root,'web/vite.config.js'),'--configLoader','native','--outDir',out,'--emptyOutDir','--logLevel','error'],{cwd:root,stdio:'pipe',timeout:240000});
  results.push(Object.fromEntries(filesAt(out).map(file=>[file,digest(join(out,file))])));
 }
 assert.deepEqual(results[0],results[1],'two clean builds must be byte-identical, including sw.js');
 const worker=readFileSync(join(folder,'first/sw.js'),'utf8'),id=/freedomgate-offline-([a-f0-9]{16})/.exec(worker)?.[1];
 assert.ok(id);assert.ok(!worker.includes('__PUBLIC_FILES__'));assert.ok(!worker.includes('__BUILD_ID__'));
 const result={reproducible:true,platform:process.platform,arch:process.arch,files:Object.keys(results[0]).length,id,workerSha256:results[0]['sw.js'],distSha256:createHash('sha256').update(JSON.stringify(results[0])).digest('hex')};
 console.log(JSON.stringify(result));
}finally{rmSync(folder,{recursive:true,force:true});}

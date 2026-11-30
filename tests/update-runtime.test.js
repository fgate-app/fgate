import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareUpdateRuntime,coordinatorArguments,isLegacyUpdater,freezeLegacyUpdater,stopLegacyUpdater} from '../server/update-runtime.js';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const commit='a'.repeat(40);
async function fixture(run){const root=await mkdtemp(join(tmpdir(),'fg-updater-runtime-'));try{
 const work=join(root,'system-work-fixture'),source=join(work,'source');for(const dir of ['server','shared','scripts','packaging'])await mkdir(join(source,dir),{recursive:true});
 await writeFile(join(work,'job.json'),JSON.stringify({commit}));await writeFile(join(source,'system-release.json'),JSON.stringify({commit,localChanges:false}));await writeFile(join(source,'package.json'),JSON.stringify({type:'module'}));await writeFile(join(source,'packaging/runtime.lock.json'),JSON.stringify({node:{version:'26.8.1',platforms:{'linux-arm64':{}}}}));
 await writeFile(join(source,'scripts/update-coordinator.mjs'),'// target coordinator');await writeFile(join(source,'server/target-only.js'),'// new updater code');await mkdir(join(source,'server/bin'));await writeFile(join(source,'server/bin/do-not-copy'),'old binary');await run({root,work,source});
 }finally{await rm(root,{recursive:true,force:true});}}
test('the target coordinator and pinned runtime are prepared before any module installer',()=>fixture(async({root,work})=>{
 const calls=[],execute=async(command,args)=>{calls.push([command,...args]);return {stdout:command.endsWith('/bin/node')?'v26.8.1\n':'',stderr:''};};
 const runtime=await prepareUpdateRuntime(work,{base:root,platform:'linux-arm64',execute});assert.ok(runtime.worker.includes('/updater-fixture/'));assert.equal(await readFile(join(runtime.root,'server/target-only.js'),'utf8'),'// new updater code');await assert.rejects(access(join(runtime.root,'server/bin/do-not-copy')));
 assert.equal(calls[0][1].endsWith('/scripts/package-tree.py'),true);assert.ok(calls[1].some(arg=>arg.endsWith('/scripts/fetch-runtime.py')));assert.ok(calls[2][0].endsWith('/runtime/node-26.8.1-arm64/bin/node'));assert.equal(calls.some(args=>args.includes('install.sh')),false);
 const command=coordinatorArguments(runtime,work);assert.ok(command.includes(runtime.starter));assert.equal(command.at(-1),work);assert.ok(command.some(arg=>arg.startsWith('--property=ExecStopPost=')));
}));
test('mismatched target source is rejected without running or replacing anything',()=>fixture(async({root,work,source})=>{
 await writeFile(join(source,'system-release.json'),JSON.stringify({commit:'b'.repeat(40),localChanges:false}));await assert.rejects(prepareUpdateRuntime(work,{base:root,execute:async()=>{throw Error('Must not execute');}}),/revision/);
}));
test('legacy handoff identifies only the updater owning the exact private job',()=>{
 const work='/opt/freedomgate/module-updates/system-work-abcd';assert.equal(isLegacyUpdater(['/opt/node/bin/node','/opt/old/scripts/system-update-worker.mjs',work],work),true);assert.equal(isLegacyUpdater(['/opt/node/bin/node','/opt/old/scripts/system-update-worker.mjs',work+'-other'],work),false);assert.equal(isLegacyUpdater(['/opt/node/bin/node','/opt/old/server/index.js',work],work),false);
});
test('legacy timeout stays suspended while an independent coordinator finishes and cleanup reaps it',{timeout:15000},async()=>{
 const child=spawn(process.execPath,['-e','process.send("ready");setTimeout(()=>process.send("expired"),2000);setInterval(()=>{},1000);'],{stdio:['ignore','ignore','ignore','ipc']});let expired=false;child.on('message',value=>{if(value==='expired')expired=true;});
 try{
  await once(child,'message');const metadata={legacyPid:child.pid,work:'/opt/freedomgate/module-updates/system-work-abcd'},readCommand=async()=>['/opt/node/bin/node','/opt/old/scripts/system-update-worker.mjs',metadata.work],execute=async(_command,args)=>{if(args[0]==='kill')throw Error('Exercise PID cleanup fallback');return {stdout:String(child.pid)};};
  await freezeLegacyUpdater(metadata,{execute,readCommand});await new Promise(resolve=>setTimeout(resolve,2200));assert.equal(expired,false,'The old timer must not cancel the new coordinator');const exited=once(child,'exit');assert.equal(await stopLegacyUpdater(metadata,{execute,readCommand}),true);await exited;
 }finally{if(child.exitCode===null && child.signalCode===null)child.kill('SIGKILL');}
});
test('cleanup never signals a different worker after a PID or job identity change',async()=>{
 let signals=0;const metadata={legacyPid:123,work:'private-job'},options={execute:async()=>({stdout:'124'}),readCommand:async()=>['/opt/node/bin/node','/opt/old/scripts/system-update-worker.mjs','private-job'],signal:()=>signals++};await assert.rejects(freezeLegacyUpdater(metadata,options),/identity/);assert.equal(await stopLegacyUpdater(metadata,options),false);assert.equal(signals,0);
});

test('the unprivileged preparation leaves runtime installation to the independent root starter',()=>fixture(async({root,work})=>{
 const calls=[];const runtime=await prepareUpdateRuntime(work,{base:root,platform:'linux-arm64',prepareNode:false,execute:async(command,args)=>{calls.push([command,...args]);return {stdout:''};}});
 assert.equal(calls.length,1);assert.ok(calls[0].includes('--verify'));await assert.rejects(access(join(root,'runtime')));assert.ok(coordinatorArguments(runtime,work).includes(runtime.starter));
}));

test('native installer hands off before dependency installation after read-only preflight',async()=>{
 const script=await readFile(new URL('../scripts/install.sh',import.meta.url),'utf8');const handoff=script.indexOf('"$ROOT/scripts/update-bootstrap.mjs"');assert.ok(handoff>script.indexOf('python3 "$ROOT/scripts/install-preflight.py"'));assert.ok(handoff<script.indexOf('apt-get update'));
});

// Isolated synthetic benchmark; never opens the installed configuration database.
import {fork,spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {prepareDomainCatalog,useBackgroundDomainCatalog} from '../server/domain-lists.js';
import {applyRoutesIfReady} from '../server/route-runtime.js';
const self=fileURLToPath(import.meta.url),childMode=process.argv[2]==='--child';
if(childMode){
 const mode=process.argv[3],delay=Number(process.argv[4]),started=performance.now();let finished=false;
 const build=async(source,destination,key)=>{await new Promise(resolve=>setTimeout(resolve,delay));await new Promise((resolve,reject)=>{const worker=spawn(process.execPath,[fileURLToPath(new URL('../server/domain-catalog-import.js',import.meta.url)),source,destination,key],{stdio:'ignore'});worker.on('error',reject);worker.on('exit',code=>code===0?resolve():reject(Error('Index worker failed')));});};
 useBackgroundDomainCatalog(mode==='background');const preparation=prepareDomainCatalog({build}).then(()=>{finished=true;});if(mode==='blocking')await preparation;
 const store=new Store(process.env.FREEDOMGATE_DB),supervisor={status:()=>({state:'running'}),setRoutes(devices,groups){assert.equal(groups[0].routeId,'block');assert.equal(groups[0].entries.length,1000);},reapply:async()=>({ok:true})};await applyRoutesIfReady(store,supervisor);
 const server=createServer(store);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const before=performance.now();assert.equal((await fetch('http://127.0.0.1:'+server.address().port+'/api/health')).status,200);
 const ready={mode,readyMs:before-started,healthMs:performance.now()-before,indexFinishedAtReady:finished,rssReady:process.memoryUsage().rss};process.send?.({type:'ready',...ready});await preparation;store.refreshDomainPresets();assert.equal(store.routeGroups()[0].entries.length,1000);process.send?.({type:'done',...ready,totalMs:performance.now()-started,rssAfterSearch:process.memoryUsage().rss});await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();
}else{
 const count=Number(process.argv[2] || 200000),delay=Number(process.argv[3] || 5000),folder=mkdtempSync(join(tmpdir(),'fg-catalog-benchmark-'));assert.ok(Number.isInteger(count)&&count>=1000&&count<=1000000);const previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=folder;
 try{
  const snapshot={version:5,repository:'fixture',ref:'a'.repeat(40),updatedAt:'2026-12-12T00:00:00Z',presets:[],lists:{}};
  for(let i=0;i<Math.ceil(count/1000);i++){const id='service'+i;snapshot.presets.push({id,label:id});snapshot.lists[id]=Array.from({length:Math.min(1000,count-i*1000)},(_,j)=>`full:host${i*1000+j}.fixture.example`);}
  const db=join(folder,'fixture.sqlite'),store=new Store(db),rule=store.addRouteGroup({name:'Synthetic block',routeId:'block',entries:['manual.example']});store.db.prepare('UPDATE route_groups SET entries=?,domain_presets=? WHERE id=?').run('[]',JSON.stringify([{id:'service0',entries:snapshot.lists.service0,label:'Service',ref:snapshot.ref}]),rule.id);store.close();mkdirSync(join(folder,'domain-lists'),{recursive:true});writeFileSync(join(folder,'domain-lists/catalog.json'),JSON.stringify(snapshot));
  const measurements=[];for(const mode of ['blocking','background']){rmSync(join(folder,'domain-lists/catalog-search.sqlite'),{force:true});await new Promise((resolve,reject)=>{let result;const child=fork(self,['--child',mode,String(delay)],{env:{...process.env,FREEDOMGATE_STATE_DIR:folder,FREEDOMGATE_DB:db},stdio:['ignore','ignore','pipe','ipc']});child.on('message',message=>{if(message.type==='done')result=message;});child.on('error',reject);child.on('exit',code=>code===0&&result?(measurements.push(result),resolve()):reject(Error('Benchmark child failed')));child.stderr.on('data',data=>process.stderr.write(data));});}
  assert.equal(measurements[1].indexFinishedAtReady,false);console.log(JSON.stringify({entries:count,presets:snapshot.presets.length,artificialWorkerDelayMs:delay,measurements},null,2));
 }finally{rmSync(folder,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}

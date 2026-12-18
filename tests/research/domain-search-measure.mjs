// Synthetic data only: compare blocking SQL with a single isolated search process.
import {mkdtempSync,rmSync,statSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {performance} from 'node:perf_hooks';import {createServer} from 'node:http';import {execFileSync} from 'node:child_process';
import {writeCatalogDatabase,openCatalogDatabase} from '../../server/domain-catalog-db.js';import {DomainSearch} from '../../server/domain-search.js';
const folder=mkdtempSync(join(tmpdir(),'fg-search-measure-')),path=join(folder,'index.sqlite'),count=Number(process.env.FG_SEARCH_ROWS||200000),worker=new DomainSearch();let db;
try{
 const presets=Array.from({length:20},(_,i)=>({id:'service-'+i,label:'Service '+i,count:count/20})),lists=Object.fromEntries(presets.map((p,i)=>[p.id,Array.from({length:Math.floor(count/20)},(_,n)=>'full:node-'+i+'-'+n+'.example.com')]));
 writeCatalogDatabase(path,{version:5,repository:'MetaCubeX/meta-rules-dat',ref:'synthetic',presets,lists},'benchmark');db=openCatalogDatabase(path);
 const measurements=[];
 for(const mode of ['before','after-cold','after-warm']){
  const server=createServer((_req,res)=>res.end('ready'));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
   const start=performance.now();let heartbeatDelay;const heartbeat=new Promise(resolve=>setTimeout(()=>{heartbeatDelay=performance.now()-start;resolve();},0));
   const health=fetch('http://127.0.0.1:'+server.address().port).then(async response=>{await response.text();return performance.now()-start;});
   const result=mode==='before'?db.search('ex'):await worker.search({path,signature:'benchmark',query:'ex'});const searchMs=performance.now()-start;await heartbeat;const healthMs=await health;
   const rss=process.memoryUsage().rss;measurements.push({mode,rows:count,matches:result.length,searchMs:Math.round(searchMs),healthMs:Math.round(healthMs),heartbeatMs:Math.round(heartbeatDelay),parentRssBytes:rss,workerRssKiB:worker.child?.pid?Number(execFileSync('ps',['-o','rss=','-p',String(worker.child.pid)],{encoding:'utf8'}).trim()):0});
  }finally{await new Promise(resolve=>server.close(resolve));}
 }
 console.log(JSON.stringify({databaseBytes:statSync(path).size,measurements,note:'Cold worker included; Child RSS reported separately; summing RSS double-counts shared pages. Throughput is not claimed faster.'}));
}finally{db?.close();await worker.close();rmSync(folder,{recursive:true,force:true});}

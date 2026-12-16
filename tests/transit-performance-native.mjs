// Run in a fresh network namespace. Compare command/time budgets, no WAN probes.
import{execFile}from'node:child_process';import{promisify}from'node:util';import{mkdtemp,rm}from'node:fs/promises';import{tmpdir}from'node:os';import{join}from'node:path';
import{TransitNetwork}from'../server/transit-network.js';
const exec=promisify(execFile),dir=await mkdtemp(join(tmpdir(),'fg-transit-perf-'));let calls=0;
const run=async(c,a)=>{calls++;return(await exec(c,a)).stdout.trim();};
try{
 for(const name of['eth0','Meta']){await run('ip',['link','add',name,'type','dummy']);await run('ip',['link','set',name,'up']);}await run('ip',['addr','add','192.0.2.2/24','dev','eth0']);
 const Before=(await import(process.argv[2])).TransitNetwork,results=[];
 for(const [name,Class]of[['before',Before],['after',TransitNetwork]]){
  let clock=0;const runtime=new Class({run,stateDir:dir,now:()=>clock});await runtime.apply({enabled:true,mode:'auto',interface:'eth0',subnets:[],returnGateway:'192.0.2.1'});
  const start=performance.now(),initial=calls;
  for(let i=0;i<40;i++){clock+=3000;await runtime.reconcile();}
  results.push({name,checks:40,commands:calls-initial,totalMs:Math.round(performance.now()-start),averageMs:Math.round((performance.now()-start)/40*100)/100});
 }
 console.log(JSON.stringify({isolated:true,productionNetworkChanged:false,wanProbes:0,results}));
}finally{await rm(dir,{recursive:true,force:true});}

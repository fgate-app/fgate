import {createHash} from 'node:crypto';
// URL fragments are not sent to the target. Separate native URL-test histories
// prevent a short group timeout from overwriting ordinary gateway health.
export const groupProbeUrl=check=>check.url+'#fg-health-'+createHash('sha256').update(JSON.stringify([check.url,check.timeout])).digest('hex').slice(0,16);
export class GroupHealthChecks {
 constructor(request,{now=Date.now,concurrency=4,capacity=1024}={}){Object.assign(this,{request,now,concurrency,capacity});this.reset();}
 reset(){this.controller?.abort();this.controller=new AbortController();this.records=new Map();this.queue=[];this.running=0;}
 stop(){this.controller.abort();this.queue=[];}
 observe(target,check,{key,path,ready=true}={}){
  if(!ready)return {state:'checking',reason:'gateway-unavailable'};
  const id=JSON.stringify([target,key,check.url,check.timeout]);let row=this.records.get(id),now=this.now();
  if(!row){
   if(this.records.size>=this.capacity){const stale=[...this.records].find(([,value])=>!value.pending);if(!stale)return {state:'checking',reason:'capacity-limit'};this.records.delete(stale[0]);}
   row={history:[]};this.records.set(id,row);
  }
  if(!row.pending && (row.startedAt===undefined || now-row.startedAt>=check.interval*1000)){
   row.pending=true;row.startedAt=now;this.queue.push({row,check,path,signal:this.controller.signal});this.drain();
  }
  if(!row.sample || now-row.sample.time>check.interval*1000+check.timeout+2000)return {state:'checking',reason:'control-pending'};
  return {...row.sample,history:row.history};
 }
 drain(){
  while(this.running<this.concurrency && this.queue.length){
   const job=this.queue.shift();if(job.signal.aborted)continue;this.running++;
   const started=this.now();
   Promise.resolve().then(()=>this.request(job.path,{timeout:job.check.timeout+1500,signal:job.signal})).then(value=>{if(job.signal.aborted)return;this.save(job.row,Number.isFinite(value?.delay) && value.delay>=0?{state:'ok',delay:value.delay}:{state:'error',reason:'control-request-failed'},started);},()=>{if(!job.signal.aborted)this.save(job.row,{state:'error',reason:'control-request-failed'},started);}).finally(()=>{if(!job.signal.aborted){job.row.pending=false;this.running--;this.drain();}});
  }
 }
 save(row,value,started){const time=this.now();row.sample={...value,time,startedAt:started};row.history=[...row.history,{time:new Date(time).toISOString(),delay:value.state==='ok'?value.delay:null}].slice(-24);}
}

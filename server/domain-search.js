import {fork} from 'node:child_process';
import {HttpError} from './http.js';
const unavailable=()=>new HttpError(503,'Domain preset search is unavailable. Try again shortly.');
const cancelled=()=>new DOMException('Search cancelled.','AbortError');
// One owned worker and a small FIFO. A cancelled child must close before reuse.
export class DomainSearch {
 constructor({maxPending=8,timeout=10000,idleMs=30000,forkProcess=()=>fork(new URL('./domain-search-worker.js',import.meta.url),[],{stdio:['ignore','ignore','ignore','ipc'],execArgv:['--max-old-space-size=96']})}={}){Object.assign(this,{maxPending,timeout,idleMs,forkProcess});this.pending=[];this.active=null;this.child=null;this.closed=false;this.nextId=0;}
 search(input,{signal}={}){
  if(signal?.aborted)return Promise.reject(cancelled());
  if(this.closed || this.pending.length>=this.maxPending && (this.active || this.child?.retiring))return Promise.reject(unavailable());
  return new Promise((resolve,reject)=>{
   const job={id:++this.nextId,input,resolve,reject,signal};
   job.abort=()=>this.stop(job,cancelled());job.timer=setTimeout(()=>this.stop(job,unavailable()),this.timeout);job.timer.unref?.();signal?.addEventListener('abort',job.abort,{once:true});
   this.pending.push(job);this.pump();
  });
 }
 complete(job,error,result){clearTimeout(job.timer);job.signal?.removeEventListener('abort',job.abort);error?job.reject(error):job.resolve(result);}
 stop(job,error){
  if(this.active===job){if(job.error)return;job.error=error;try{this.child?.kill('SIGKILL');}catch{}return;}
  const index=this.pending.indexOf(job);if(index<0)return;this.pending.splice(index,1);this.complete(job,error);
 }
 pump(){
  if(this.closed || this.active || this.child?.retiring || !this.pending.length)return;
  clearTimeout(this.idleTimer);
  const job=this.active=this.pending.shift();
  let child=this.child;
  if(!child){
   try{child=this.child=this.forkProcess();}
   catch{this.active=null;this.complete(job,unavailable());this.pump();return;}
   child.on('message',value=>{
    const active=this.active;if(!active || active.error || value?.id!==active.id)return;
    this.active=null;
    if(value.error)this.complete(active,Object.assign(unavailable(),Number.isInteger(value.errcode)?{errcode:value.errcode}:{}));
    else if(Array.isArray(value.result))this.complete(active,null,value.result);else this.complete(active,unavailable());
    child.channel?.unref();child.unref?.();this.pump();
    if(!this.active && !this.pending.length){this.idleTimer=setTimeout(()=>{if(this.child!==child || this.active)return;child.retiring=true;child.ref?.();child.channel?.ref();try{child.kill('SIGKILL');}catch{}},this.idleMs);this.idleTimer.unref?.();}
   });
   child.once('error',()=>{if(this.active)this.active.error??=unavailable();try{child.kill('SIGKILL');}catch{}});
   child.once('close',()=>{
    if(this.child!==child)return;this.child=null;
    const active=this.active;this.active=null;if(active)this.complete(active,active.error||unavailable());
    this.closedResolve?.();this.pump();
   });
  }
  child.ref?.();child.channel?.ref();
  try{child.send({...job.input,id:job.id},error=>{if(error)this.stop(job,unavailable());});}catch{this.stop(job,unavailable());}
 }
 close(){
  if(this.closing)return this.closing;
  this.closed=true;clearTimeout(this.idleTimer);for(const job of this.pending.splice(0))this.complete(job,unavailable());
  if(!this.child)return this.closing=Promise.resolve();
  this.closing=new Promise(resolve=>this.closedResolve=resolve);this.child.ref?.();this.child.channel?.ref();
  if(this.active)this.stop(this.active,unavailable());else try{this.child.kill('SIGKILL');}catch{}
  return this.closing;
 }
}

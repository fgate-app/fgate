import {HttpError} from './http.js';
import {randomUUID} from 'node:crypto';
// One server-side quiet window across clients. Browser navigation cannot lose it.
export class InlineChanges {
 constructor(apply,{delay=5000,onSettled}={}){this.instance=randomUUID();this.apply=apply;this.onSettled=onSettled;this.delay=delay;this.tail=Promise.resolve();this.value={revision:0,state:'idle',deadline:null,error:null};}
 status(){return {...this.value,instance:this.instance,remainingMs:this.value.state==='pending'?Math.max(0,this.value.deadline-Date.now()):0};}
 enqueue(action){
  const closed=()=>Object.assign(new HttpError(503,'System changes are unavailable while the system is stopping.'),{code:'CHANGES_QUEUE_CLOSED'});
  if(this.closed)return Promise.reject(closed());
  const result=this.tail.then(()=>{if(this.closed)throw closed();return action();});this.tail=result.catch(()=>{});return result;
 }
 change(action){return this.enqueue(async()=>{
  const result=await action();
  if(this.closed)return result;
  clearTimeout(this.timer);
  this.value={revision:this.value.revision+1,state:'pending',deadline:Date.now()+this.delay,error:null};
  const revision=this.value.revision;
  this.timer=setTimeout(()=>{void this.enqueue(()=>this.commit(revision)).catch(()=>{});},this.delay);
  this.timer.unref?.();
  return result;
 });}
 async commit(revision){
  if(this.closed || revision!==this.value.revision || this.value.state!=='pending')return;
  this.value={...this.value,state:'applying',deadline:null};
  try{await this.apply();if(this.closed)return;this.value={...this.value,state:'applied',error:null};}
  catch(error){if(this.closed)return;this.value={...this.value,state:'error',error:error.message || "Could not apply changes."};}
  this.onSettled?.(this.status());
 }
 close(){this.closed=true;clearTimeout(this.timer);return this.tail;}
}

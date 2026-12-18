// One pending timer and one task per recovery. No periodic network probes.
export class RecoveryJob {
 constructor({run,allowed=()=>true,delays=[1000,5000,15000,60000,300000],repeat=false,now=Date.now,schedule=setTimeout,cancel=clearTimeout,onState=()=>{},shouldRetry=()=>true}){Object.assign(this,{run,allowed,delays,repeat,now,schedule,cancel,onState,shouldRetry});this.generation=0;this.attempts=0;this.readyAt=null;this.state='idle';this.timer=null;this.pending=null;this.closed=false;}
 set(state){this.state=state;this.onState({state,attempts:this.attempts});}
 current(generation){return !this.closed && generation===this.generation && this.allowed();}
 request({immediate=false}={}){
  if(this.closed || !this.allowed())return;
  if(this.task){if(this.taskGeneration!==this.generation)this.pending={generation:this.generation,immediate};return;}
  if(this.timer!==null)return;
  if(this.readyAt!==null && this.now()-this.readyAt>=60000)this.attempts=0;
  this.readyAt=null;this.scheduleAttempt(immediate?0:undefined);
 }
 scheduleAttempt(delay){
  if(this.closed)return;
  if(!this.allowed()){this.set('paused');return;}
  if(this.attempts>=this.delays.length && !this.repeat){this.set('failed');return;}
  const generation=this.generation,token={};this.set('waiting');
  if(!this.current(generation))return;
  this.timerToken=token;
  this.timer=this.schedule(()=>{
   if(this.timerToken!==token)return;
   this.timer=null;this.timerToken=null;
   if(!this.current(generation)){if(!this.closed && generation===this.generation)this.set('paused');return;}
   const controller=new AbortController();this.controller=controller;this.taskGeneration=generation;
   const isCurrent=()=>this.current(generation) && !controller.signal.aborted;
   const task=Promise.resolve().then(()=>{
    if(!isCurrent())return;
    this.attempts++;this.set('recovering');
    if(isCurrent())return this.run({isCurrent,signal:controller.signal});
   }).then(result=>{if(!isCurrent())return;if(result?.ok===false)throw Error('Recovery did not complete.');this.readyAt=this.now();this.set('ready');})
    .catch(error=>{if(isCurrent()){if(this.shouldRetry(error))this.scheduleAttempt();else this.set('failed');}})
    .finally(()=>{
     if(this.task!==task)return;this.task=null;
     if(this.controller===controller)this.controller=null;
     const pending=this.pending;this.pending=null;
     if(pending && this.current(pending.generation))this.scheduleAttempt(pending.immediate?0:undefined);
    });
   this.task=task;
  },delay??this.delays[Math.min(this.attempts,this.delays.length-1)]);
  this.timer?.unref?.();
 }
 reset(){if(this.closed)return;this.stop();this.attempts=0;this.readyAt=null;this.set('idle');}
 stop(){this.generation++;this.pending=null;this.controller?.abort();if(this.timer!==null)this.cancel(this.timer);this.timer=null;this.timerToken=null;this.set('paused');}
 close(){if(!this.closed){this.closed=true;this.stop();}return this.task || Promise.resolve();}
}

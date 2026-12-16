// One pending timer and one task per recovery. No periodic network probes.
export class RecoveryJob {
 constructor({run,allowed=()=>true,delays=[1000,5000,15000,60000,300000],repeat=false,now=Date.now,schedule=setTimeout,cancel=clearTimeout,onState=()=>{},shouldRetry=()=>true}){Object.assign(this,{run,allowed,delays,repeat,now,schedule,cancel,onState,shouldRetry});this.generation=0;this.attempts=0;this.readyAt=null;this.state='idle';}
 set(state){this.state=state;this.onState({state,attempts:this.attempts});}
 request({immediate=false}={}){
  if(this.timer || this.task || !this.allowed())return;
  if(this.readyAt!==null && this.now()-this.readyAt>=60000)this.attempts=0;
  this.readyAt=null;this.scheduleAttempt(immediate?0:undefined);
 }
 scheduleAttempt(delay){
  if(!this.allowed()){this.set('paused');return;}
  if(this.attempts>=this.delays.length && !this.repeat){this.set('failed');return;}
  const generation=this.generation;this.set('waiting');
  this.timer=this.schedule(()=>{this.timer=null;if(generation!==this.generation || !this.allowed()){this.set('paused');return;}this.attempts++;this.set('recovering');
   this.task=Promise.resolve().then(()=>this.run()).then(result=>{if(result?.ok===false)throw Error('Recovery did not complete.');if(generation===this.generation){const ready=this.allowed();if(ready)this.readyAt=this.now();this.set(ready?'ready':'paused');}}).catch(error=>{if(generation===this.generation){if(this.shouldRetry(error))this.scheduleAttempt();else this.set('failed');}}).finally(()=>{this.task=null;});
  },delay??this.delays[Math.min(this.attempts,this.delays.length-1)]);
  this.timer?.unref?.();
 }
 reset(){this.stop();this.attempts=0;this.readyAt=null;this.set('idle');}
 stop(){this.generation++;if(this.timer)this.cancel(this.timer);this.timer=null;this.set('paused');}
}

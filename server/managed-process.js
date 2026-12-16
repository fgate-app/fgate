// Stop one owned child. Clear the escalation timer when it exits so an old
// timer cannot signal a completed process after the next configuration apply.
export function stopManagedProcess(child,{timeout=3000}={}) {
 if(!child || typeof child.kill!=='function' || typeof child.once!=='function' || child.exitCode!=null || child.signalCode!=null)return Promise.resolve();
 return new Promise(resolve=>{
  let timer,settled=false;
  const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);child.removeListener('exit',finish);child.removeListener('error',finish);resolve();};
  child.once('exit',finish);child.once('error',finish);
  timer=setTimeout(()=>{try{child.kill('SIGKILL');}catch{}finish();},timeout);
  try{child.kill('SIGTERM');}catch{finish();}
 });
}

// Only an unexpected exit of the currently owned child can request recovery.
export function watchManagedProcess(owner,child,label){
 child.on('exit',(code,signal)=>{
  if(owner.process!==child)return;
  owner.process=null;
  if(owner.state==='running'){owner.state='error';owner.error=`${label} exited (${signal || code})`;owner.onUnexpectedExit?.();}
 });
 child.on('error',error=>{
  if(owner.process!==child)return;
  owner.process=null;owner.state='error';owner.error=error.code || error.message;owner.onUnexpectedExit?.();
 });
}

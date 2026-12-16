import {RecoveryJob} from './recovery-job.js';
export function serviceRecovery(service,{run,allowed=()=>true,...options}){
 const job=new RecoveryJob({...options,run,allowed:()=>allowed() && service.recoveryWanted!==false,onState:value=>{service.recovery=value;}});
 service.onUnexpectedExit=()=>job.request();
 service.onExplicitStart=()=>job.reset();
 service.onExplicitStop=()=>job.stop();
 return job;
}

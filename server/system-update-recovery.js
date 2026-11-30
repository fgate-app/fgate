// Called by the independent unit's ExecStopPost, including forced termination.
export async function recoverInterruptedUpdate(row,{work,execute,transaction}={}){
 if(row.work!==work || !['installing','restarting','verifying'].includes(row.state))return null;
 let restored=false;
 if(['core','modules'].includes(row.phase) && /^\/opt\/freedomgate\/deploy-backups\/[a-zA-Z0-9_-]+$/.test(row.backup||'')){
  try{await execute('python3',[transaction,'restore',row.backup,'--restart'],{timeout:180000});restored=true;}catch{}
 }
 return {state:'error',work:null,error:restored?'System update was interrupted. The previous application version has been restored.':'System update was interrupted. Check the installed version before retrying.'};
}

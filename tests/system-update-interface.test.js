import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldReloadUpdatedInterface} from '../web/src/lib/system-update-interface.js';
test('updated modules interface reloads once after the new application is ready',()=>{
 const system={current:'new',phase:'modules',state:'installing'};
 assert.equal(shouldReloadUpdatedInterface('old',system),true);
 for(const loaded of [null,'new'])assert.equal(shouldReloadUpdatedInterface(loaded,system),false);
 for(const patch of [{phase:'core'},{state:'error'},{current:'—'}])assert.equal(shouldReloadUpdatedInterface('old',{...system,...patch}),false);
});
import {recoverInterruptedUpdate} from '../server/system-update-recovery.js';
test('forced interruption rolls back either phase but never a different or completed job',async()=>{
 for(const phase of ['core','modules']){
  const commands=[],row={work:'job',state:'installing',phase,backup:'/opt/freedomgate/deploy-backups/fixture'};
  const options={work:'job',transaction:'transaction.py',execute:async(...args)=>commands.push(args)};
  const result=await recoverInterruptedUpdate(row,options);assert.equal(result.state,'error');assert.match(result.error,/restored/);assert.equal(commands.length,1);assert.deepEqual(commands[0][1],['transaction.py','restore',row.backup,'--restart']);
  for(const change of [{state:'updated'},{work:'different'}])assert.equal(await recoverInterruptedUpdate({...row,...change},options),null);
  assert.match((await recoverInterruptedUpdate(row,{...options,execute:async()=>{throw Error('Restore failed');}})).error,/Check the installed version/);
  assert.match((await recoverInterruptedUpdate({...row,backup:'/untrusted' },options)).error,/Check the installed version/);
 }
});

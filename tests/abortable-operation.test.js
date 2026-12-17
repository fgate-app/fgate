import {test} from 'node:test';
import assert from 'node:assert/strict';
import {abortableOperation} from '../web/src/lib/abortable-operation.js';
test('deadline aborts the child signal and late completion cannot replace the timeout',async()=>{
 let signal,complete;const pending=abortableOperation(child=>{signal=child;return new Promise(resolve=>{complete=resolve;});},{timeoutMs:20});await assert.rejects(pending,{name:'TimeoutError'});assert.equal(signal.aborted,true);complete('late');
});
test('cancelled operations do not start work and normal completion stays intact',async()=>{
 const controller=new AbortController();controller.abort();let started=false;await assert.rejects(abortableOperation(()=>{started=true;},{signal:controller.signal}),{name:'AbortError'});assert.equal(started,false);assert.equal(await abortableOperation(async()=>42),42);
});

test('timeout normalization rejects invalid values and avoids browser timer overflow',async()=>{
 const {operationTimeout,defaultOperationTimeoutMs}=await import('../web/src/lib/abortable-operation.js');
 for(const value of [undefined,null,NaN,Infinity,-1,0])assert.equal(operationTimeout(value),defaultOperationTimeoutMs);
 assert.equal(operationTimeout(20),20);assert.equal(operationTimeout(Number.MAX_SAFE_INTEGER),2147483647);
});

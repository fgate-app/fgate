export const defaultOperationTimeoutMs=45000;
export function operationTimeout(value){return Number.isFinite(value) && value>0?Math.min(value,2147483647):defaultOperationTimeoutMs;}
// The operation receives a child signal. Race the UI deadline even if an adapter
// fails to settle on abort; late replies cannot become successful results.
export async function abortableOperation(operation,{signal,timeoutMs=defaultOperationTimeoutMs}={}){
 signal?.throwIfAborted();const controller=new AbortController();let timer,abort,rejectStop;
 const stop=new Promise((_,reject)=>{rejectStop=reject;});
 const cancel=reason=>{controller.abort(reason);rejectStop(reason);};
 abort=()=>cancel(signal.reason || new DOMException('Aborted','AbortError'));
 signal?.addEventListener('abort',abort,{once:true});
 const delay=operationTimeout(timeoutMs);
 timer=setTimeout(()=>cancel(new DOMException('Operation timed out.','TimeoutError')),delay);
 try{const value=await Promise.race([Promise.resolve().then(()=>{controller.signal.throwIfAborted();return operation(controller.signal);}),stop]);signal?.throwIfAborted();return value;}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

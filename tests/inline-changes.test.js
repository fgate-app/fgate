import test from 'node:test';
import assert from 'node:assert/strict';
import {InlineChanges} from '../server/inline-changes.js';
test('inline changes apply once after five quiet seconds; every change resets the same server timer',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});let calls=0,edits=0;const queue=new InlineChanges(async()=>{calls++;});
 try{
  await queue.change(()=>edits++);assert.equal(queue.status().deadline-Date.now(),5000);assert.equal(queue.status().remainingMs,5000);assert.equal(edits,1);assert.equal(calls,0);
  t.mock.timers.tick(4000);assert.equal(queue.status().remainingMs,1000);await queue.change(()=>edits++);t.mock.timers.tick(4999);await queue.tail;assert.equal(calls,0);
  t.mock.timers.tick(1);await queue.tail;assert.equal(calls,1);assert.equal(edits,2);assert.equal(queue.status().state,'applied');assert.equal(queue.status().remainingMs,0);
  t.mock.timers.tick(10000);await queue.tail;assert.equal(calls,1);
 }finally{queue.close();}
});
test('invalid actions do not postpone valid changes; closing cancels timers; failures are visible and recover on the next change',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});let fail=true;const queue=new InlineChanges(async()=>{if(fail)throw Error('fixture');});
 await queue.change(()=>{});const deadline=queue.status().deadline;await assert.rejects(queue.change(()=>{throw Error('invalid');}));assert.equal(queue.status().deadline,deadline);
 t.mock.timers.tick(5000);await queue.tail;assert.equal(queue.status().state,'error');assert.equal(queue.status().error,'fixture');
 fail=false;await queue.change(()=>{});t.mock.timers.tick(5000);await queue.tail;assert.equal(queue.status().state,'applied');
 await queue.change(()=>{});queue.close();t.mock.timers.tick(5000);await queue.tail;assert.equal(queue.status().state,'pending');
});
test('close rejects accepted-but-not-started writes and all new actions',async()=>{
 let release,writes=0;const queue=new InlineChanges(async()=>{}),running=queue.enqueue(()=>new Promise(resolve=>release=resolve));await Promise.resolve();const pending=queue.enqueue(()=>writes++),rejection=assert.rejects(pending,{code:'CHANGES_QUEUE_CLOSED'});const closed=queue.close();release();await Promise.all([running,closed,rejection]);await assert.rejects(queue.change(()=>writes++),{code:'CHANGES_QUEUE_CLOSED'});await assert.rejects(queue.enqueue(()=>writes++),{code:'CHANGES_QUEUE_CLOSED'});assert.equal(writes,0);
});
test('closing an active change drains it without creating a late timer',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});let release,applied=0;const queue=new InlineChanges(async()=>applied++),pending=queue.change(async()=>{await new Promise(resolve=>release=resolve);return 'saved';});await Promise.resolve();let drained=false;const closed=queue.close().then(()=>drained=true);await Promise.resolve();assert.equal(drained,false);release();assert.equal(await pending,'saved');await closed;t.mock.timers.tick(6000);await queue.tail;assert.equal(applied,0);assert.equal(queue.status().state,'idle');
});
test('closing during apply suppresses late state/notifications and drains the apply',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date']});let release,notices=0;const queue=new InlineChanges(()=>new Promise(resolve=>release=resolve),{onSettled:()=>notices++});await queue.change(()=>{});t.mock.timers.tick(5000);await Promise.resolve();const closed=queue.close();release();await closed;assert.equal(notices,0);assert.equal(queue.status().state,'applying');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {adguardState} from '../web/src/lib/adguard-state.js';
test('AdGuard distinguishes disabled protection from a running DNS service without hiding failures or changing legacy defaults',()=>{
 for(const [input,expected] of [[{state:'running',protectionEnabled:false,filtering:true},'disabled'],[{state:'running',protectionEnabled:true},'running'],[{state:'running'},'running'],[{state:'error',protectionEnabled:false},'error'],[{state:'stopped',protectionEnabled:false},'stopped'],[null,undefined]])assert.equal(adguardState(input),expected);
});

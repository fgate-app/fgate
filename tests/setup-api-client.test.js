import test from 'node:test';
import assert from 'node:assert/strict';
import {createSetupApiAdapter} from '../web/src/lib/setup-api.js';
import {ZAPRET_PRESETS} from '../shared/zapret.js';
const report=(body,ok)=>({progress:{state:'completed'},path:{configChanged:false},...(body.strategy?{strategy:body.strategy}:{}),targetReports:body.domains.map(domain=>({domain,path:{engineVerified:true,chain:[{id:body.gatewayId}]},attempts:[{outcome:ok?'ok':'failed'}]}))});
test('gateway progress precedes its request and adds no extra network calls',async()=>{
 const events=[],calls=[],adapter=createSetupApiAdapter(async(path,options)=>{const body=JSON.parse(options.body);assert.equal(events.length,1);calls.push({path,body});return report(body,true);});
 assert.deepEqual(await adapter.probe({id:'vpn',engine:'xray'},{onProgress:value=>events.push(value)}),{ok:true});assert.deepEqual(events,[{strategy:null}]);assert.equal(calls.length,1);assert.equal(calls[0].path,'setup/probe');assert.deepEqual(calls[0].body,{gatewayId:'vpn',domains:['www.gstatic.com']});
});
test('DPI progress follows actual attempts, in order, and stops at the winning strategy',async()=>{
 const events=[],calls=[],adapter=createSetupApiAdapter(async(path,options)=>{const body=JSON.parse(options.body);assert.equal(events.at(-1).strategy,body.strategy);calls.push(body);return report(body,calls.length===3);});
 assert.deepEqual(await adapter.probe({id:'builtin-dpi',engine:'zapret'},{onProgress:value=>events.push(value)}),{ok:true});assert.deepEqual(events.map(row=>row.strategy),ZAPRET_PRESETS.slice(0,3).map(row=>row.id));assert.equal(calls.length,3);
});
test('cancelling a gateway probe does not emit a status or start another strategy afterward',async()=>{
 const controller=new AbortController(),events=[];let calls=0;const adapter=createSetupApiAdapter(async(path,options)=>{calls++;controller.abort();return report(JSON.parse(options.body),false);});
 await assert.rejects(adapter.probe({id:'builtin-dpi',engine:'zapret'},{signal:controller.signal,onProgress:value=>events.push(value)}),{name:'AbortError'});assert.equal(calls,1);assert.equal(events.length,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHealth} from '../web/src/lib/route-health.js';
const profiles=[{id:'a'},{id:'b'},{id:'off',enabled:false}],groups=[{id:'g',members:['a','b']},{id:'outer',members:['g']},{id:'empty',members:[]},{id:'cycle',members:['cycle']}];
const data=(a,b,selected='a')=>({available:true,profiles:{a:{httpStatus:a},b:{httpStatus:b}},groups:{g:{selectedId:selected},outer:{selectedId:selected}}});
test('route marker uses probe evidence; idle traffic and missing telemetry are not failures',()=>{
 assert.equal(routeHealth('a',profiles,groups,data('ok','error')),'ok');
 for(const status of ['error','timeout'])assert.equal(routeHealth('a',profiles,groups,data(status,'ok')),'error');
 for(const status of ['checking','unmeasured'])assert.equal(routeHealth('a',profiles,groups,data(status,'ok')),'unknown');
 assert.equal(routeHealth('a',profiles,groups,{available:false}),'unknown');
 assert.equal(routeHealth('off',profiles,groups,null),'error');assert.equal(routeHealth('missing',profiles,groups,null),'error');assert.equal(routeHealth('block',profiles,groups,null),null);
});
test('groups use selected path and handle all failed members, nesting and cycles',()=>{
 assert.equal(routeHealth('g',profiles,groups,data('ok','error')),'ok');assert.equal(routeHealth('g',profiles,groups,data('error','error')),'error');
 assert.equal(routeHealth('g',profiles,groups,data('error','ok')),'error');assert.equal(routeHealth('outer',profiles,groups,data('ok','error')),'ok');
 assert.equal(routeHealth('g',profiles,groups,data('ok','error',null)),'unknown');assert.equal(routeHealth('g',profiles,groups,data('checking','checking','stale')),'unknown');assert.equal(routeHealth('empty',profiles,groups,null),'error');assert.equal(routeHealth('cycle',profiles,groups,null),'unknown');
});

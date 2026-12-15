import test from 'node:test';import assert from 'node:assert/strict';import {otherTrafficId,ruleTrafficSeries,ruleTrafficValue} from '../web/src/lib/rule-traffic-series.js';
const rules=[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}];
test('collapsed rules become one Other series per bucket without changing totals or mutating data',()=>{
 const hidden=new Set(['b','c']),{series,collapsed}=ruleTrafficSeries(rules,hidden,'Other'),buckets=[{values:{a:10,b:20,c:30}},{values:{a:3,b:2,c:1}}],before=structuredClone(buckets);
 assert.deepEqual(series.map(rule=>rule.id),['a',otherTrafficId]);assert.equal(series[1].name,'Other');assert.equal(series[1].aggregate,true);assert.equal(series[1].color,'graphite');
 for(const bucket of buckets)assert.equal(series.reduce((sum,rule)=>sum+ruleTrafficValue(bucket,rule.id,collapsed),0),Object.values(bucket.values).reduce((a,b)=>a+b,0));
 assert.equal(ruleTrafficValue(buckets[0],otherTrafficId,collapsed),50);assert.deepEqual(buckets,before);assert.equal(rules.length,3);
});
test('all collapsed rules still display traffic; stale saved IDs do not create phantom categories',()=>{
 const {series,collapsed}=ruleTrafficSeries(rules,new Set(['a','b','c','deleted']),'Другое');assert.deepEqual(series.map(rule=>rule.name),['Другое']);assert.equal(ruleTrafficValue({values:{a:2,b:4,c:8}},series[0].id,collapsed),14);assert.deepEqual(ruleTrafficSeries(rules,new Set(['deleted']),'Other').series,rules);assert.deepEqual(ruleTrafficSeries([],new Set(['deleted']),'Other').series,[]);
});
test('restoring a separate rule keeps its identity and removes it from the Other sum; missing and invalid bytes are safe',()=>{
 const hidden=new Set(['b','c']);hidden.delete('b');const {series,collapsed}=ruleTrafficSeries(rules,hidden,'Other');assert.deepEqual(series.map(rule=>rule.id),['a','b',otherTrafficId]);assert.equal(ruleTrafficValue({values:{a:1,b:2,c:4}},otherTrafficId,collapsed),4);assert.equal(ruleTrafficValue({values:{c:-3}},otherTrafficId,collapsed),0);assert.equal(ruleTrafficValue({},otherTrafficId,collapsed),0);
});

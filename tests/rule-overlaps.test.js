import test from 'node:test';import assert from 'node:assert/strict';
import {analyzeRuleOverlaps,overlapAtom} from '../shared/rule-overlaps.js';
const rule=(id,entries,extra={})=>({id,name:id,entries,...extra});
test('effective first match: Google presets shadow YouTube; reordering and disabled rules clear warnings',()=>{
 const google=rule('google',[],{manualEntries:[],presets:[{entries:['google.com','youtube.com','googlevideo.com']}]}),youtube=rule('youtube',['www.youtube.com','googlevideo.com']);
 assert.equal(analyzeRuleOverlaps([google,youtube]).warnings.youtube.kind,'full');assert.deepEqual(analyzeRuleOverlaps([youtube,google]).warnings.youtube,undefined);assert.deepEqual(analyzeRuleOverlaps([{...google,enabled:false},youtube]).warnings,{});
});
test('partial matches, suffix boundaries and full names are distinguished',()=>{
 assert.equal(analyzeRuleOverlaps([rule('a',['full:youtube.com']),rule('b',['youtube.com'])]).warnings.b,undefined);assert.equal(analyzeRuleOverlaps([rule('a',['youtube.com']),rule('b',['notyoutube.com'])]).warnings.b,undefined);
 assert.equal(analyzeRuleOverlaps([rule('a',['youtube.com']),rule('b',['youtube.com','example.org'])]).warnings.b.kind,'partial');
});
test('IP ranges include IPv4/IPv6 and individual addresses without textual prefix guesses',()=>{
 for(const [a,b] of [['10.0.0.0/8','10.2.3.4'],['2001:db8::/32','2001:db8:1::1'],['0.0.0.0/0','192.0.2.0/24']])assert.equal(analyzeRuleOverlaps([rule('a',[a]),rule('b',[b])]).warnings.b.kind,'full');
 assert.equal(analyzeRuleOverlaps([rule('a',['10.0.0.0/9']),rule('b',['10.0.0.0/8'])]).warnings.b,undefined);assert.equal(analyzeRuleOverlaps([rule('a',['10.0.0.0/8']),rule('b',['100.0.0.1'])]).warnings.b,undefined);assert.equal(overlapAtom('2001:db8::1').key,overlapAtom('2001:0db8:0:0:0:0:0:1').key);
});
test('device scopes and global DNS blocks follow effective priority',()=>{
 const a=rule('a',['com'],{devices:['192.0.2.1']}),b=rule('b',['youtube.com'],{devices:['192.0.2.2']});assert.equal(analyzeRuleOverlaps([a,b]).warnings.b,undefined);assert.equal(analyzeRuleOverlaps([a,{...b,devices:[]}]).warnings.b.kind,'partial');assert.equal(analyzeRuleOverlaps([a,{...b,devices:a.devices}]).warnings.b.kind,'full');
 const block=rule('block',['youtube.com'],{routeId:'block'});assert.equal(analyzeRuleOverlaps([b,block]).warnings.b.kind,'full');
});
test('manual and preset exceptions never become false shadowing; opaque expressions are never executed',()=>{
 const source=rule('a',[],{manualEntries:[],presets:[{entries:['com'],exclusions:['youtube.com']}]});assert.equal(analyzeRuleOverlaps([source,rule('b',['youtube.com'])]).warnings.b,undefined);assert.equal(analyzeRuleOverlaps([source,rule('b',['google.com'])]).warnings.b.kind,'full');
 assert.equal(analyzeRuleOverlaps([rule('a',['com','exclude:youtube.com']),rule('b',['youtube.com'])]).warnings.b,undefined);assert.equal(analyzeRuleOverlaps([rule('a',['full:ads.com']),rule('b',['com','exclude:ads.com'])]).warnings.b,undefined);
 const expression='regexp:(a+)+$';assert.equal(analyzeRuleOverlaps([rule('a',[expression]),rule('b',[expression])]).warnings.b.kind,'full');assert.equal(analyzeRuleOverlaps([rule('a',['*.example.com']),rule('b',['x.example.com'])]).limited,true);
});

test('partially excluded regions still overlap, but a union of IP exclusions can remove an entire range',()=>{
 const source=rule('a',[],{manualEntries:[],presets:[{entries:['youtube.com'],exclusions:['ads.youtube.com']}]});assert.equal(analyzeRuleOverlaps([source,rule('b',['youtube.com'])]).warnings.b.kind,'partial');assert.equal(analyzeRuleOverlaps([source,rule('b',['full:www.youtube.com'])]).warnings.b.kind,'full');
 assert.equal(analyzeRuleOverlaps([rule('a',['10.0.0.0/8','exclude:10.0.0.0/9']),rule('b',['10.0.0.0/8'])]).warnings.b.kind,'partial');
 assert.equal(analyzeRuleOverlaps([rule('a',['10.0.0.0/8','exclude:10.0.0.0/9','exclude:10.128.0.0/9']),rule('b',['10.0.0.0/8'])]).warnings.b,undefined);
});

test('bounded owner lists and unusual restored identifiers remain safe',()=>{
 const groups=Array.from({length:7},(_,i)=>rule('owner'+i,['com']));const result=analyzeRuleOverlaps([...groups,rule('__proto__',['youtube.com'])]);assert.ok(Object.hasOwn(result.warnings,'__proto__'));assert.equal(result.warnings.__proto__.earlierIds.length,5);assert.equal(result.warnings.__proto__.moreRules,true);
});

test('specific exceptions before broad rules are intentional; broad-first still warns',()=>{
 for(const [specific,broad] of [['site.com','com'],['сайт.рф','рф'],['site.ru','ru'],['www.example.com','example.com'],['full:example.com','example.com'],['192.0.2.1','192.0.2.0/24'],['2001:db8::1','2001:db8::/32']]){
  assert.deepEqual(analyzeRuleOverlaps([rule('specific',[specific]),rule('broad',[broad])]).warnings,{},specific+' before '+broad);
  assert.equal(analyzeRuleOverlaps([rule('broad',[broad]),rule('specific',[specific])]).warnings.specific.kind,'full',broad+' before '+specific);
 }
 const result=analyzeRuleOverlaps([rule('first',['site.com']),rule('mixed',['com','site.com','other.org'])]);
 assert.equal(result.warnings.mixed.kind,'partial');assert.deepEqual(result.warnings.mixed.examples,['site.com']);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSetupDraft,createSetupPlan,setupIssues,setupSteps,setupStepsFor,setupResumeStep,setupServiceRoute,setupOtherRoute,setupServices} from '../web/src/lib/initial-setup.js';
test('setup uses the selected traffic route without a second direct consent and requires a usable interface',()=>{
 const draft={...createSetupDraft(),gateway:'builtin-dpi',availableGateways:['builtin-dpi']};draft.serviceRoutes=Object.fromEntries(draft.services.map(id=>[id,'builtin-dpi']));assert.equal(Object.hasOwn(draft,'allowDirect'),false);assert.deepEqual(setupIssues(draft),[]);
 assert.deepEqual(setupIssues(draft,{hasTransit:false}),['network']);draft.network='wifi';assert.deepEqual(setupIssues(draft,{hasWifi:false}),['network']);
 draft.network='wired';assert.deepEqual(setupIssues(draft,{hasEthernet:false}),['network']);
 draft.otherTraffic='gateway';draft.gateway='';assert.ok(setupIssues(draft).includes('route'));
});
test('setup drafts do not share service settings',()=>{const a=createSetupDraft(),b=createSetupDraft();a.services.pop();a.serviceRoutes.youtube='vpn';assert.equal(b.services.length,6);assert.deepEqual(b.serviceRoutes,{});assert.ok(!setupSteps.includes('checks'));assert.deepEqual(setupServices.map(row=>row.name),['YouTube','Telegram','Discord','Facebook','Instagram','X (Twitter)']);});
test('setup preview messages and step labels exist in all interface languages',()=>{
 const source=readFileSync('web/src/components/InitialSetupWizard.vue','utf8')+readFileSync('web/src/components/SetupConnectionsStep.vue','utf8')+readFileSync('web/src/components/SetupServicesStep.vue','utf8');const keys=[...source.matchAll(/['"](setup\.[\w.-]+)['"]/g)].map(x=>x[1]).filter(x=>!x.endsWith('.'));
 for(const locale of ['en','ru','zh-CN']){const dict=JSON.parse(readFileSync(`web/src/locales/${locale}.json`));for(const key of ['password.confirm',...keys,...['checking','unavailable','local','gateways','load-error','interrupted'].map(x=>'setup.connectionSummary.'+x),...setupStepsFor(true).map(x=>'setup.step.'+x),...['label','count','current','complete','upcoming','error'].map(x=>'stepper.'+x)])assert.ok(dict[key],`${locale}: ${key}`);}
});

test('new installations create an account before connections; existing users skip account creation',()=>{assert.deepEqual(setupStepsFor(false),setupSteps);assert.deepEqual(setupStepsFor(true),['account',...setupSteps]);});

test('wizard defaults to fake-IP and keeps ad and tracker blocking independent',()=>{
 const a=createSetupDraft(),b=createSetupDraft();assert.equal(a.dns,'fake-ip');assert.equal(a.blockAds,true);assert.equal(a.blockTrackers,true);
 a.blockAds=false;assert.equal(a.blockTrackers,true);assert.equal(b.blockAds,true);
 a.gateway='builtin-direct';a.availableGateways=['builtin-direct'];a.serviceRoutes=Object.fromEntries(a.services.map(id=>[id,'builtin-direct']));
 for(const ads of [false,true])for(const trackers of [false,true])assert.deepEqual(setupIssues({...a,blockAds:ads,blockTrackers:trackers}),[]);
 assert.ok(setupIssues({...a,dns:'redir-host'}).includes('dns'));assert.ok(setupIssues({...a,blockTrackers:'true'}).includes('filtering'));
});

test('service routes are independent and only checked services require an available gateway',()=>{
 const draft={...createSetupDraft(),gateway:'builtin-dpi',availableGateways:['builtin-direct','builtin-dpi','builtin-tor'],services:['youtube','telegram'],serviceRoutes:{youtube:'builtin-tor',telegram:'builtin-dpi',discord:'missing'}};
 assert.deepEqual(setupIssues(draft),[]);assert.equal(setupServiceRoute(draft,'youtube'),'builtin-tor');assert.equal(setupServiceRoute(draft,'telegram'),'builtin-dpi');
 draft.services.push('discord');assert.ok(setupIssues(draft).includes('route'));draft.services.pop();
 draft.otherTraffic='builtin-tor';assert.deepEqual(setupIssues(draft),[]);draft.otherTraffic='missing';assert.ok(setupIssues(draft).includes('route'));
 assert.equal(setupOtherRoute({...draft,otherTraffic:'direct'}),'builtin-direct');assert.equal(setupOtherRoute({...draft,otherTraffic:'gateway'}),'builtin-dpi');
 const second=createSetupDraft();draft.serviceRoutes.youtube='builtin-direct';assert.deepEqual(second.serviceRoutes,{});
});

test('unfinished service routes do not silently borrow the common gateway',()=>{
 const draft={...createSetupDraft(),gateway:'builtin-dpi',availableGateways:['builtin-dpi']};assert.ok(setupIssues(draft).includes('route'));assert.equal(setupServiceRoute(draft,'youtube'),'');
 draft.services=[];assert.ok(!setupIssues(draft).includes('route'));draft.services=['unknown'];draft.serviceRoutes.unknown='builtin-direct';assert.ok(setupIssues(draft).includes('route'));
 assert.equal(setupServiceRoute({gateway:'legacy'},'youtube'),'legacy');
});

test('final plan excludes unchecked service settings while the editable draft retains them',()=>{
 const draft=createSetupDraft();draft.services=['youtube'];draft.serviceRoutes={youtube:'vpn',discord:'tor'};draft.serviceWarnings={youtube:true,discord:true};draft.serviceStrategies={discord:'nfqws2'};
 const plan=createSetupPlan(draft);assert.deepEqual(plan.serviceRoutes,{youtube:'vpn'});assert.deepEqual(plan.serviceWarnings,{youtube:true});assert.deepEqual(plan.serviceStrategies,{youtube:null});assert.equal(draft.serviceRoutes.discord,'tor');plan.availableGateways.push('new');assert.deepEqual(draft.availableGateways,[]);
});

test('malformed resume positions cannot produce an unknown wizard step or jump to completion',()=>{
 for(const value of [NaN,Infinity,1.5,'2',null,undefined])assert.equal(setupResumeStep(value),0);
 assert.equal(setupResumeStep(-1),0);assert.equal(setupResumeStep(2),2);assert.equal(setupResumeStep(999),3);
});

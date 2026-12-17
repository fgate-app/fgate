// Presentation model only: applying a plan belongs to the privileged setup API.
export function setupStepsFor(setupRequired){return setupRequired?['account',...setupSteps]:[...setupSteps];}
export const setupSteps=['connection','network','dns','services','review'];
export function setupResumeStep(value){return Number.isSafeInteger(value)?Math.min(setupSteps.indexOf('services'),Math.max(0,value)):0;}
export {setupServices} from '../../../shared/setup-services.js';
import {setupServices} from '../../../shared/setup-services.js';
export function setupServiceRoute(draft,id){return draft.serviceRoutes?draft.serviceRoutes[id] || '':draft.gateway;}
export function setupOtherRoute(draft){return draft.otherTraffic==='direct'?'builtin-direct':draft.otherTraffic==='gateway'?draft.gateway:draft.otherTraffic;}
export function createSetupDraft(){return {gateway:'',availableGateways:[],network:'transit',dns:'fake-ip',blockAds:true,blockTrackers:true,services:setupServices.map(row=>row.id),serviceRoutes:{},serviceStrategies:{},serviceWarnings:{},otherTraffic:'builtin-direct'};}
export function setupIssues(draft,{hasWifi=true,hasEthernet=true,hasTransit=true}={}){
 const issues=[],available=Array.isArray(draft.availableGateways)?draft.availableGateways:[],services=Array.isArray(draft.services)?draft.services:null;
 if(!draft.gateway || !available.includes(draft.gateway))issues.push('gateway');
 if(!['transit','wifi','wired'].includes(draft.network) || draft.network==='wifi'&&!hasWifi || draft.network==='wired'&&!hasEthernet || draft.network==='transit'&&!hasTransit)issues.push('network');
 if(draft.dns!=='fake-ip')issues.push('dns');
 if(typeof draft.blockAds!=='boolean' || typeof draft.blockTrackers!=='boolean')issues.push('filtering');
 if(!services || services.some(id=>!setupServices.some(row=>row.id===id) || setupServiceRoute(draft,id)!=='builtin-direct' && !available.includes(setupServiceRoute(draft,id))) || !setupOtherRoute(draft) || setupOtherRoute(draft)!=='builtin-direct' && !available.includes(setupOtherRoute(draft)))issues.push('route');
 return issues;
}
export function createSetupPlan(draft){
 const services=[...new Set(draft.services)];
 return JSON.parse(JSON.stringify({...draft,services,availableGateways:[...draft.availableGateways],otherTraffic:setupOtherRoute(draft),serviceRoutes:Object.fromEntries(services.map(id=>[id,setupServiceRoute(draft,id)])),serviceStrategies:Object.fromEntries(services.map(id=>[id,draft.serviceStrategies?.[id] || null])),serviceWarnings:Object.fromEntries(services.map(id=>[id,draft.serviceWarnings?.[id]===true]))}));
}

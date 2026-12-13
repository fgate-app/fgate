// Explicit opt-in only: public identity services are never ordinary health targets.
export const dnsIdentityProfiles=Object.freeze([{id:'akamai',name:'Akamai · whoami.akamai.net',domain:'whoami.akamai.net'}]);
export function dnsIdentityProfile(value='off'){
 if(value==='off')return null;
 const profile=dnsIdentityProfiles.find(row=>row.id===value);
 if(!profile)throw Error('Invalid DNS identity profile.');return profile;
}
export const dnsIdentityVerified=row=>row?.state==='ok' && row.rcode===0 && row.recursiveEgress?.length>0 && !row.truncated && row.pathObservation?.state==='verified';
export function summarizeDnsIdentity(report){
 const comparisons=report.providers.map(provider=>{
  const rows=report.attempts.filter(row=>row.provider===provider.id),valid=rows.filter(dnsIdentityVerified),udp=valid.find(row=>row.transport==='udp'),doh=valid.find(row=>row.transport==='doh');
  const answers=row=>[...new Set((row?.recursiveEgress || []))].sort();
  return {provider:provider.id,state:udp && doh?'observed':'incomplete',identityAnswerDiffers:udp && doh?JSON.stringify(answers(udp))!==JSON.stringify(answers(doh)):null,control:{kind:'encrypted-query-same-gateway',state:doh?'available':'unavailable',independentGateway:false},cause:null,confidence:'undetermined'};
 });
 const observed=comparisons.filter(row=>row.state==='observed');
 return {...report,state:'completed',outcome:report.reason?'unavailable':observed.length===comparisons.length?'observed':report.attempts.some(dnsIdentityVerified)?'partial':'unavailable',comparisons,diagnosis:{cause:null,confidence:'undetermined'},independentControlGateway:{state:'unavailable',reason:'not-tested'},limitations:['recursive-egress-is-not-resolver-identity','forwarders-and-anycast','identity-answer-can-be-copied','no-independent-control-gateway']};
}

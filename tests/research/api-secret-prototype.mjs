// Research-only v2 projection; production v1 routes and token scopes are untouched.
export function subscriptionMetadata(source,access){
 if(!access.scopes.includes('read') || !access.canView)throw Object.assign(Error('forbidden'),{status:403});
 const fields=['id','name','enabled','intervalHours','updatedAt','nextAt','count','configCount','missing','recordsComplete'];
 return {...Object.fromEntries(fields.filter(key=>Object.hasOwn(source,key)).map(key=>[key,source[key]])),records:(source.records||[]).map(row=>Object.fromEntries(['key','label','type','profileId','enabled','available','inUse'].filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]])))};
}
export function subscriptionSecret(source,access){
 subscriptionMetadata(source,access);
 if(!access.scopes.includes('subscriptions:secrets:read') || !access.canEdit || !['admin','operator'].includes(access.role))throw Object.assign(Error('forbidden'),{status:403});
 return {url:source.url};
}

import {bulkClientId,bulkCapabilities} from '../shared/table-bulk.js';
import {randomUUID} from 'node:crypto';
const OPERATION_RETENTION_MS=7*86400000;
// Explicit contract: never turn arbitrary internal endpoints into public endpoints.
const routes=[
 ['POST',/^\/gateways\/bulk$/,'/api/profiles/bulk','gateways:write'],
 ['POST',/^\/groups\/bulk$/,'/api/connection-groups/bulk','gateways:write'],
 ['POST',/^\/subscriptions\/bulk$/,'/api/gateway-subscriptions/bulk','gateways:write'],
 ['POST',/^\/rules\/(groups|devices|locals)\/bulk$/,'/api/routes/$1/bulk','rules:write'],
 ['GET',/^\/clients$/,'/api/clients','read'],
 ['POST',/^\/clients\/bulk$/,'/api/clients/bulk','clients:write'],
 ['GET',/^\/dns$/,'/api/dns','read'],
 ['PUT',/^\/dns\/resolvers$/,'/api/dns/resolvers','dns:write'],
 ['GET',/^\/state$/,'/api/dashboard','read'],
 ['GET',/^\/health$/,'/api/health','read'],
 ['GET',/^\/gateways$/,'/api/profiles','read'],
 ['POST',/^\/gateways$/,'/api/profiles/import','gateways:write'],
 ['PUT|DELETE',/^\/gateways\/([\w-]+)$/,'/api/profiles/$1','gateways:write'],
 ['GET',/^\/groups$/,'/api/connection-groups','read'],
 ['POST',/^\/groups$/,'/api/connection-groups','gateways:write'],
 ['PUT|DELETE',/^\/groups\/([\w-]+)$/,'/api/connection-groups/$1','gateways:write'],
 ['GET',/^\/subscriptions$/,'/api/gateway-subscriptions','read'],
 ['POST',/^\/subscriptions\/preview$/,'/api/gateway-subscriptions/preview','gateways:write'],
 ['GET',/^\/subscriptions\/([\w-]+)$/,'/api/gateway-subscriptions/$1','read'],
 ['POST',/^\/subscriptions$/,'/api/gateway-subscriptions','gateways:write'],
 ['PUT|DELETE',/^\/subscriptions\/([\w-]+)$/,'/api/gateway-subscriptions/$1','gateways:write'],
 ['PUT',/^\/subscriptions\/([\w-]+)\/settings$/,'/api/gateway-subscriptions/$1/settings','gateways:write'],
 ['POST',/^\/subscriptions\/([\w-]+)\/refresh$/,'/api/gateway-subscriptions/$1/refresh','gateways:write'],
 ['GET',/^\/rules$/,'/api/routes','read'],
 ['POST',/^\/rules\/(groups|devices|locals)$/,'/api/routes/$1','rules:write'],
 ['PUT|DELETE',/^\/rules\/(groups|devices|locals)\/([\w-]+)$/,'/api/routes/$1/$2','rules:write'],
 ['PUT',/^\/rules\/(groups|devices|locals)\/([\w-]+)\/enabled$/,'/api/routes/$1/$2/enabled','rules:write'],
 ['POST',/^\/rules\/groups\/([\w-]+)\/move$/,'/api/routes/groups/$1/move','rules:write'],
];
export function publicRoute(method,path){for(const [methods,pattern,target,scope] of routes)if(methods.split('|').includes(method)&&pattern.test(path))return {path:path.replace(pattern,target),scope};return null;}
export function publicFailure(status){const code=({400:'invalid_request',401:'unauthorized',403:'forbidden',404:'not_found',409:'conflict',413:'request_too_large',415:'unsupported_media_type',429:'rate_limited',503:'unavailable'})[status]||'operation_failed';return {error:{code,message:({401:'A valid API token is required.',403:'The token does not permit this action.',404:'The resource or endpoint was not found.',409:'The action conflicts with the current configuration.'})[status]||'The request could not be completed. Check the request and system state.'}};}
export class ApiOperations {
 constructor(db){this.db=db;db.exec(`CREATE TABLE IF NOT EXISTS api_operations(id TEXT PRIMARY KEY,token_id TEXT NOT NULL,state TEXT NOT NULL,revision INTEGER,instance TEXT,created_at INTEGER NOT NULL); UPDATE api_operations SET state='interrupted' WHERE state='pending';`);}
 create(tokenId,apply){const id=randomUUID(),pending=['pending','applying'].includes(apply?.state);this.db.prepare('DELETE FROM api_operations WHERE created_at<?').run(Date.now()-OPERATION_RETENTION_MS);this.db.prepare('INSERT INTO api_operations VALUES(?,?,?,?,?,?)').run(id,tokenId,pending?'pending':'completed',pending?apply.revision:null,pending?apply.instance:null,Date.now());return this.get(tokenId,id,apply);}
 settle(current){this.db.prepare("UPDATE api_operations SET state=? WHERE state='pending' AND instance=? AND revision<=?").run(current.state==='applied'?'completed':'failed',current.instance,current.revision);}
 get(tokenId,id,current){const row=this.db.prepare('SELECT id,state,revision,instance,created_at AS createdAt FROM api_operations WHERE token_id=? AND id=? AND created_at>?').get(tokenId,id,Date.now()-OPERATION_RETENTION_MS);if(!row)return null;if(row.state==='pending'){
   const state=row.instance!==current.instance?'interrupted':'pending';
   if(state!==row.state){this.db.prepare('UPDATE api_operations SET state=? WHERE id=?').run(state,id);row.state=state;}
  }return {id:row.id,state:row.state,createdAt:row.createdAt};}
}

// Keep browser error details private, including partial successes returned as HTTP 200.
export function publicResult(path,data){
 if(path.endsWith('/bulk') && Array.isArray(data?.failed))return {...data,failed:data.failed.map(({id})=>({id,...publicFailure(502)}))};
 if(path==='/api/clients' && Array.isArray(data?.clients))return {clients:data.clients.map(row=>{
  const client=Object.fromEntries(['ip','mac','hostname','staticIp','online','transit','remote','expiresAt'].filter(key=>row[key]!==undefined).map(key=>[key,row[key]]));
  return {...client,bulkId:bulkCapabilities('clients',row).includes('unpin')?bulkClientId(row):null};
 })};
 return data;
}

import {transaction} from './database.js';
import {BULK_LIMIT,bulkCapabilities,bulkDeletionOrder,bulkClientId} from '../shared/table-bulk.js';
import {connectionGroupLinks} from '../shared/connection-groups.js';
import {SYSTEM_LOCAL_ID,isSystemLocalRoute} from './local-dns.js';
import {HttpError} from './http.js';
const kinds=new Set(['profiles','groups','subscriptions','route-groups','route-devices','route-locals','clients']);
export function validateBulkInput(input){
 if(!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).some(key=>!['ids','action'].includes(key)) || !['enable','disable','delete','refresh','unpin'].includes(input.action) || !Array.isArray(input.ids) || !input.ids.length || input.ids.length>BULK_LIMIT || input.ids.some(id=>typeof id!=='string'||! /^[a-zA-Z0-9_-]{1,100}$/.test(id)) || new Set(input.ids).size!==input.ids.length)throw new HttpError(400,'Select between 1 and 1000 unique rows and a supported action.');
 return input;
}
export function createTableBulk({store,subscriptions,filterPolicy,serialize,apply,validateGateways=async()=>{},verifyGateway=()=>{},applyClientLeases=async()=>{}}){
 function rows(kind){
  if(kind==='profiles'){const membership=subscriptions.membership();return store.profiles().map(row=>({...row,...membership.get(row.id)}));}
  if(kind==='clients')return store.staticLeases().map(row=>({...row,id:bulkClientId(row),staticIp:row.ip}));
  if(kind==='groups')return store.connectionGroups();
  if(kind==='subscriptions')return subscriptions.list();
  if(kind==='route-groups')return store.routeGroups();
  if(kind==='route-devices')return store.deviceRoutes();
  return filterPolicy.localRoutes();
 }
 function selection(kind,{ids,action}){
  const all=rows(kind),byId=new Map(all.map(row=>[row.id,row])),selected=ids.map(id=>byId.get(id));
  if(selected.some(row=>!row))throw new HttpError(409,'Some selected rows no longer exist. Refresh the table.');
  if(selected.some(row=>!bulkCapabilities(kind,row).includes(action)))throw new HttpError(400,'Some selected rows do not support this action.');
  return {all,selected};
 }
 async function refresh(kind,input){
  const {selected}=selection(kind,input),sources=kind==='subscriptions'?selected.map(row=>row.id):[...new Set(selected.map(row=>row.subscriptionId))],succeeded=[],failed=[];
  for(const id of sources){const targets=kind==='subscriptions'?[id]:selected.filter(row=>row.subscriptionId===id).map(row=>row.id);try{await subscriptions.refresh(id);succeeded.push(...targets);}catch(error){failed.push(...targets.map(id=>({id,error:error.message})));}}
  return {succeeded,failed};
 }
 return async(kind,input)=>{
  if(!kinds.has(kind))throw new HttpError(400,'Unsupported table.');validateBulkInput(input);
  if(input.action==='refresh'){
   if(!['profiles','subscriptions'].includes(kind))throw new HttpError(400,'Some selected rows do not support this action.');
   return refresh(kind,input);
  }
  return serialize(async()=>{
   if(kind==='clients')return filterPolicy.mutate(async()=>{
    const {selected}=selection(kind,input),before=store.staticLeases();
    try{transaction(store.db,()=>{for(const row of selected)store.unpinStaticLease(row.mac);});await applyClientLeases(store.staticLeases());}
    catch(error){transaction(store.db,()=>{store.db.exec('DELETE FROM static_leases');const insert=store.db.prepare('INSERT INTO static_leases(mac,ip,hostname,created_at) VALUES(?,?,?,?)');for(const row of before)insert.run(row.mac,row.ip,row.hostname,row.createdAt);});try{await applyClientLeases(before);}catch{throw Error('Could not restore static addresses. Check the network service and retry.');}throw error;}
    return {succeeded:input.ids,failed:[]};
   });
   const {all,selected}=selection(kind,input),{ids,action}=input,enabled=action==='enable';
   if(kind==='subscriptions'){if(action==='delete')subscriptions.removeMany(ids);else subscriptions.setEnabled(ids,enabled);return {succeeded:ids,failed:[]};}
   if(kind==='profiles' && selected.some(row=>row.subscriptionId && subscriptions.busy.has(row.subscriptionId)))throw new HttpError(409,'This subscription is already updating.');
   const changed=action==='delete'?selected:selected.filter(row=>(row.enabled!==false)!==enabled);
   if(!changed.length)return {succeeded:ids,failed:[]};
   const extras=kind==='profiles'?['profiles','profile_configs','geph_credentials','gateway_subscriptions']:kind==='groups'?['connection_groups']:[];
   const locks=kind==='profiles' && action==='delete'?[...new Set(selected.map(row=>row.subscriptionId).filter(Boolean))]:[];
   for(const id of locks)subscriptions.busy.add(id);
   try{await filterPolicy.change(async()=>{
    if(kind==='profiles'){
     if(action==='delete'){for(const id of bulkDeletionOrder(all,ids,row=>row.gatewayId?[row.gatewayId]:[])){store.removeProfile(id);}subscriptions.forgetProfiles(ids);}
     else{
      if(enabled)for(const engine of new Set(changed.map(row=>row.engine)))verifyGateway(engine);
      for(const row of changed)store.updateProfile(row.id,{enabled});
      if(enabled)await validateGateways(changed.map(row=>store.profileSnapshot(row.id)));
     }
    }else if(kind==='groups'){
     if(action==='delete')for(const id of bulkDeletionOrder(all,ids,connectionGroupLinks))store.removeConnectionGroup(id);
     else for(const row of changed)store.saveConnectionGroup(row.id,{enabled});
    }else{
     const type=kind.slice('route-'.length),remove={groups:'removeRouteGroup',devices:'removeDeviceRoute',locals:'removeLocalRoute'}[type];
     for(const row of changed){if(action==='delete')store[remove](row.id);else if(type==='locals' && row.id===SYSTEM_LOCAL_ID)store.setSystemLocalNameEnabled(enabled);else{if(type==='locals' && isSystemLocalRoute(row))throw new HttpError(400,'This local name is managed by the system.');store.setRouteEnabled(type,row.id,enabled);}}
    }
   },{apply,extraTables:extras});
   for(const id of locks)subscriptions.notifyChange(subscriptions.repository.get(id));
   }finally{for(const id of locks)subscriptions.busy.delete(id);}
   return {succeeded:ids,failed:[]};
  });
 };
}

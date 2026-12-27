import {AUTO_GROUP_ID} from './auto-group.js';
export const BULK_LIMIT=1000;
export const bulkClientId=client=>'client-'+(client.remote?'remote-'+client.accessPointId+'-'+client.id:client.transit?'ip-'+client.ip:String(client.mac || '').toLowerCase().replaceAll(':',''));
export function bulkCapabilities(kind,row){
 if(kind==='profiles')return row.builtin || row.engine==='direct'?[]:['enable','disable','delete',...(row.subscriptionId?['refresh']:[])];
 if(kind==='clients')return !row.remote && !row.transit && row.staticIp?['unpin']:[];
 if(kind==='subscriptions')return ['enable','disable','delete','refresh'];
 if(kind==='groups')return ['enable','disable',...(row.id===AUTO_GROUP_ID || row.builtin?[]:['delete'])];
 return ['enable','disable',...(row.system?[]:['delete'])];
}
// Delete referrers before the selected dependencies they refer to.
export function bulkDeletionOrder(rows,ids,links){
 const selected=new Set(ids),map=new Map(rows.map(row=>[row.id,row])),edges=new Map(),incoming=new Map(ids.map(id=>[id,0]));
 for(const id of ids){const refs=[...new Set(links(map.get(id)).filter(ref=>selected.has(ref)))];edges.set(id,refs);for(const ref of refs)incoming.set(ref,incoming.get(ref)+1);}
 const ready=ids.filter(id=>!incoming.get(id)),result=[];
 for(let i=0;i<ready.length;i++){const id=ready[i];result.push(id);for(const ref of edges.get(id)){incoming.set(ref,incoming.get(ref)-1);if(!incoming.get(ref))ready.push(ref);}}
 if(result.length!==ids.length)throw Error('Selected items contain a dependency cycle.');
 return result;
}

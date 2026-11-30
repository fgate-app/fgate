import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Store} from '../server/store.js';import {createServer} from '../server/index.js';
test('regional API validates selectors, exposes resolved membership and rolls back kind/settings on apply failure',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-region-api-')),previousState=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const store=new Store(':memory:'),p=store.importProfile({name:'Fixture',value:'socks5://192.0.2.1:1080'});let fail=false;
 const sup={_routes:{connectionGroups:[]},status:()=>({state:'running'}),gatewayLocations:{get:()=>({status:'ok',countryCode:'US'})},setRoutes(d,g,p,c,connectionGroups){this._routes={devices:d,groups:g,profiles:p,configs:c,connectionGroups};},reapply:async()=>({ok:!fail}),controller:async()=>{}};
 const server=createServer(store,{supervisor:sup});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Regional API fixture 12345'})});const auth=await setup.json(),headers={'Content-Type':'application/json',Cookie:setup.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':auth.csrf};
 const request=(path,body,method='PUT')=>fetch(base+'/api/'+path,{method,headers,body:JSON.stringify(body)});
 const created=await request('connection-groups',{name:'US',kind:'region',regionSettings:{locations:['country:US'],fallbackId:'builtin-auto'}},'POST');assert.equal(created.status,201);const g=await created.json();const groups=await (await fetch(base+'/api/connection-groups',{headers})).json();assert.deepEqual(groups.find(row=>row.id===g.id).resolvedMembers,[p.id]);
 assert.equal((await request('connection-groups/'+g.id,{regionSettings:{locations:['country:US'],fallbackId:g.id}})).status,400);
 fail=true;assert.equal((await request('connection-groups/'+g.id,{regionSettings:{locations:['region:european-union'],fallbackId:null}})).status,400);assert.deepEqual(store.connectionGroups().find(row=>row.id===g.id).regionSettings,{locations:['country:US'],fallbackId:'builtin-auto'});fail=false;
 assert.equal((await request('connection-groups/'+g.id,{enabled:false})).status,200);assert.deepEqual((await (await fetch(base+'/api/connection-groups',{headers})).json()).find(row=>row.id===g.id).resolvedMembers,[]);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();if(previousState===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previousState;rmSync(dir,{recursive:true,force:true});}
});

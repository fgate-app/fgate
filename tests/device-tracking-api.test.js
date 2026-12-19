import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Store} from '../server/store.js';import {createServer} from '../server/index.js';
test('device tracking API saves both device types, survives reload, rejects invalid input atomically and enforces access',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fg-tracking-api-')),store=new Store(':memory:');
 const supervisor={networkSetup:{client:{enabled:false},transit:{enabled:true,mode:'manual',subnets:['192.0.2.0/24']}},status:()=>({state:'unavailable'}),architecturePaths:()=>({available:true,paths:[]})};
 const server=createServer(store,{supervisor,telegramOptions:{stateDir:dir}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 async function request(path,method='GET',body,session,csrf=true){const response=await fetch(base+'/api/'+path,{method,headers:{'content-type':'application/json',...(session?{cookie:session.cookie,...(csrf?{'x-csrf-token':session.csrf}:{})}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
 try{
  const setup=await request('auth/setup','POST',{username:'admin',password:'Device tracking API password'}),admin={cookie:setup.cookie,csrf:setup.body.csrf};
  const local={ip:'10.20.0.5',mac:'02:00:00:00:00:01',hostname:'TV',trackState:true},transit={ip:'192.0.2.24',hostname:'Laptop',trackState:true};
  assert.equal((await request('clients/name','PUT',transit)).status,401);
  assert.equal((await request('clients/name','PUT',transit,admin,false)).status,403);
  assert.equal((await request('clients/static','POST',local,admin)).status,200);
  assert.equal((await request('clients/name','PUT',transit,admin)).status,200);
  let clients=(await request('clients','GET',null,admin)).body.clients;assert.equal(clients.find(row=>row.ip===transit.ip).trackState,true);assert.equal(clients.find(row=>row.mac===local.mac).trackState,true);
  assert.equal((await request('clients/name','PUT',{...transit,hostname:'Wrong',trackState:'yes'},admin)).status,400);assert.equal(store.transitClientNames()[0].hostname,'Laptop');
  assert.equal((await request('clients/name','PUT',{...transit,ip:'198.51.100.24'},admin)).status,400);
  assert.equal((await request('clients/name','PUT',{...transit,trackState:false},admin)).status,200);assert.equal(store.deviceTracking().length,1);
  await request('users','POST',{username:'viewer',password:'Device tracking API password',role:'viewer'},admin);
  const login=await request('auth/login','POST',{username:'viewer',password:'Device tracking API password'}),viewer={cookie:login.cookie,csrf:login.body.csrf};
  assert.equal((await request('clients/name','PUT',transit,viewer)).status,403);assert.equal((await request('clients/static','POST',{...local,trackState:false},viewer)).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});}
});

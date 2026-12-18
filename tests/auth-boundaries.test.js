import test from 'node:test';
import assert from 'node:assert/strict';
import {createHook} from 'node:async_hooks';
import {request as httpRequest} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Readable} from 'node:stream';
import {Store} from '../server/store.js';
import {Auth} from '../server/auth.js';
import {createServer} from '../server/index.js';
import {readJsonBody} from '../server/http.js';
const password='Synthetic original password 123';

test('login rechecks password, existence, disabled status and current permissions after hashing',async()=>{
 const store=new Store(':memory:'),auth=new Auth(store.db);
 try{
  const owner=await auth.create({username:'owner',password:'Synthetic replacement password 456'},true);
  const replacement=store.db.prepare('SELECT password_hash FROM users WHERE id=?').get(owner.id).password_hash;
  for(const scenario of ['password','disabled','removed','permissions','sections']){
   const user=await auth.create({username:'user_'+scenario,password,role:'admin'});
   const pending=auth.login(user.username,password,'synthetic-'+scenario);
   if(scenario==='password'){store.db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(replacement,user.id);store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);}
   if(scenario==='disabled')auth.update(user.id,{disabled:true});
   if(scenario==='removed')store.db.prepare('DELETE FROM users WHERE id=?').run(user.id);
   if(scenario==='permissions')auth.update(user.id,{role:'viewer'});
   if(scenario==='sections')auth.update(user.id,{sectionAccess:{settings:{view:true,edit:false}}});
   if(scenario==='permissions' || scenario==='sections'){
    const login=await pending;assert.equal(login.user.role,scenario==='permissions'?'viewer':'admin');assert.equal(login.user.sectionAccess.settings.edit,false);assert.equal(auth.session(login.token).sectionAccess.settings.edit,false);
   }else{
    await assert.rejects(pending,error=>error.status===401);assert.equal(store.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').get(user.id).n,0,scenario);
   }
  }
 }finally{store.close();}
});

test('configured setup refuses before password derivation while concurrent first setup still has one owner',async()=>{
 const store=new Store(':memory:'),auth=new Auth(store.db);
 try{
  const results=await Promise.allSettled([auth.create({username:'first',password},true),auth.create({username:'second',password},true)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(auth.users().length,1);
  await auth.dummy;
  let hashes=0;const hook=createHook({init(id,type){if(type==='SCRYPTREQUEST')hashes++;}}).enable();
  try{await assert.rejects(auth.create({username:'third',password},true),error=>error.status===409);assert.equal(hashes,0);}finally{hook.disable();}
 }finally{store.close();}
});

// Send headers only: an early rejection must not wait for an unauthorized body.
function incomplete(base,path,{cookie,csrf}={}){
 return new Promise((resolve,reject)=>{
  const req=httpRequest(new URL(path,base),{method:'POST',agent:false,headers:{'content-type':'application/json','content-length':'1048576',...(cookie?{cookie}:{}),...(csrf?{'x-csrf-token':csrf}:{})}},res=>{res.resume();res.once('end',()=>{resolve(res.statusCode);req.destroy();});});
  req.setTimeout(2000,()=>req.destroy(Error('Authorization waited for request body.')));req.once('error',reject);req.flushHeaders();
 });
}
async function fixture(action){
 const dir=mkdtempSync(join(tmpdir(),'fg-auth-boundary-')),previous=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=dir;
 const store=new Store(':memory:'),auth=new Auth(store.db);await auth.create({username:'owner',password},true);
 const viewer=await auth.create({username:'viewer',password,role:'viewer'}),limited=await auth.create({username:'limited',password,role:'admin'});
 auth.update(limited.id,{sectionAccess:{settings:{view:true,edit:false},gateways:{view:false,edit:false}}});
 let interfaces=[];const server=createServer(store,{interfaces:()=>interfaces});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const login=async username=>{const res=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password})});assert.equal(res.status,200);return {cookie:res.headers.get('set-cookie').split(';')[0],...(await res.json())};};
 try{await action({store,auth,viewer,base,login,setInterfaces:value=>{interfaces=value;}});}finally{await new Promise(resolve=>server.close(resolve));await server.cleanup;store.close();rmSync(dir,{recursive:true,force:true});if(previous===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=previous;}
}

test('protected HTTP requests reject missing session, CSRF, section or role before reading the body',()=>fixture(async({base,login})=>{
 assert.equal(await incomplete(base,'/api/profiles'),401);
 assert.equal(await incomplete(base,'/api/auth/restore/unknown'),401);
 assert.equal(await incomplete(base,'/api/auth/setup'),409);
 const owner=await login('owner'),viewer=await login('viewer'),limited=await login('limited');
 assert.equal(await incomplete(base,'/api/profiles',{cookie:owner.cookie}),403,'missing CSRF');
 assert.equal(await incomplete(base,'/api/profiles',{cookie:limited.cookie,csrf:limited.csrf}),403,'closed section');
 assert.equal(await incomplete(base,'/api/system/action',{cookie:viewer.cookie,csrf:viewer.csrf}),403,'read-only role');
 const malformed=await fetch(base+'/api/profiles',{method:'POST',headers:{cookie:owner.cookie,'x-csrf-token':owner.csrf,'content-type':'application/json'},body:'{'});assert.equal(malformed.status,400,'authorized body is still validated');
}));

test('only known restore POST endpoints receive the large payload allowance',async()=>{
 const payload=JSON.stringify({value:'x'.repeat(300001)});
 for(const url of ['/api/auth/restore/unknown','/api/configuration/unknown','/api/configuration/backups'])await assert.rejects(readJsonBody(Object.assign(Readable.from([payload]),{method:'POST',url})),error=>error.status===413,url);
 for(const url of ['/api/auth/restore/preview','/api/auth/restore/apply','/api/configuration/preview','/api/configuration/restore'])assert.ok(await readJsonBody(Object.assign(Readable.from([payload]),{method:'POST',url})));
});

test('read-only network responses hide Wi-Fi secrets without changing saved settings or editor access',()=>fixture(async({store,base,login,setInterfaces})=>{
 const setup={uplink:{interface:'eth0'},client:{interface:'wlan0',type:'ap',enabled:true,ssid:'Synthetic network',password:'synthetic-wifi-password',subnet:'10.20.0.1/24'},dhcp:{start:'10.20.0.100',end:'10.20.0.200'}};
 store.db.prepare('INSERT OR REPLACE INTO network_settings VALUES(1,?)').run(JSON.stringify(setup));const saved=store.networkSettingsRecord();
 const sessions=await Promise.all(['owner','viewer','limited'].map(login));
 for(const available of [[],[{name:'eth0',type:'ethernet',state:'up',carrier:true},{name:'wlan0',type:'wifi',state:'up',carrier:true}],[{name:'eth0',type:'ethernet',state:'up',carrier:true}]]){
  setInterfaces(available);
  for(const session of sessions){const response=await fetch(base+'/api/network',{headers:{cookie:session.cookie}});assert.equal(response.status,200);const data=await response.json();assert.equal(data.setup.client.password,session.user.username==='owner'?setup.client.password:'');if(session.user.username!=='owner')assert.ok(!JSON.stringify(data).includes(setup.client.password));}
  assert.equal(store.networkSettingsRecord(),saved);
 }
 setInterfaces([{name:'eth0',type:'ethernet',state:'up',carrier:true},{name:'wlan0',type:'wifi',state:'up',carrier:true}]);
 const owner=sessions[0],response=await fetch(base+'/api/network',{method:'PUT',headers:{cookie:owner.cookie,'x-csrf-token':owner.csrf,'content-type':'application/json'},body:JSON.stringify(setup)});
 assert.equal(response.status,200);assert.equal((await response.json()).setup.client.password,setup.client.password);assert.equal(store.networkSettings().client.password,setup.client.password);
}));

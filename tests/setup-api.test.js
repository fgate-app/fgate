import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {createServer} from '../server/index.js';
import {ConfigurationBackups,encryptConfiguration,generateBackupSecret} from '../server/configuration-backup.js';
const interfaces=[{name:'eth0',type:'ethernet',carrier:true,addresses:['192.0.2.10/24']},{name:'wlan0',type:'wifi'}];
async function fixture(action,options={}){
 const directory=mkdtempSync(join(tmpdir(),'fg-setup-api-')),old=process.env.FREEDOMGATE_STATE_DIR;process.env.FREEDOMGATE_STATE_DIR=directory;
 const store=new Store(':memory:'),server=createServer(store,{interfaces:()=>interfaces,resourceFetch:async()=>{throw Error('Offline fixture');},...options});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const req=async(path,{method='GET',body,session,csrf=true}={})=>{const response=await fetch(base+'/api/'+path,{method,headers:{'content-type':'application/json',...(session?{cookie:session.cookie,...(csrf?{'x-csrf-token':session.csrf}:{})}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
 try{await action({store,server,directory,req});}finally{server.closeAllConnections();await new Promise(r=>server.close(r));await server.cleanup;store.close();if(old===undefined)delete process.env.FREEDOMGATE_STATE_DIR;else process.env.FREEDOMGATE_STATE_DIR=old;rmSync(directory,{recursive:true,force:true});}
}
const owner=async req=>{const value=await req('auth/setup',{method:'POST',body:{username:'owner',password:'Fixture setup secret 123',startWizard:true}});assert.equal(value.status,200);return {cookie:value.cookie,csrf:value.data.csrf};};
test('setup endpoints require an administrator, section edit access and CSRF; real probes use resolved gateway IDs',()=>fixture(async({req,store})=>{
 assert.equal((await req('setup/context')).status,401);const session=await owner(req);assert.equal((await req('auth/session',{session})).data.setupPending,true);
 const context=await req('setup/context',{session});assert.equal(context.status,200);assert.ok(context.data.profiles.some(row=>row.id==='builtin-tor'));assert.equal((await req('setup/probe',{method:'POST',body:{gatewayId:'builtin-direct',domains:['example.com']},session,csrf:false})).status,403);
 const probe=await req('setup/probe',{method:'POST',body:{gatewayId:'builtin-direct',domains:['example.com']},session});assert.equal(probe.status,200);assert.equal(probe.data.observed,true);
 await req('users',{method:'POST',body:{username:'viewer',password:'Viewer fixture password',role:'viewer'},session});const login=await req('auth/login',{method:'POST',body:{username:'viewer',password:'Viewer fixture password'}}),viewer={cookie:login.cookie,csrf:login.data.csrf};assert.equal((await req('setup/context',{session:viewer})).status,403);
 await req('setup/skip',{method:'POST',body:{},session});assert.equal((await req('auth/session',{session})).data.setupPending,false);assert.equal(store.hasNetworkSettings(),false);
},{setupOptions:{probe:async(store,supervisor,input)=>{assert.equal(input.gatewayId,'builtin-direct');return {observed:true};}}}));
test('encrypted-file restoration before the first owner requires bootstrap credentials and closes after setup',()=>fixture(async({req,store,directory})=>{
 const bootstrap=await req('auth/session');assert.equal(bootstrap.data.setupRequired,true);assert.ok(bootstrap.data.csrf);const session={cookie:bootstrap.cookie,csrf:bootstrap.data.csrf};
 const source=new Store(':memory:');let file;const secret=generateBackupSecret();try{const {Auth}=await import('../server/auth.js');await new Auth(source.db).create({username:'restored',password:'Restored fixture secret'},true);file=await encryptConfiguration(new ConfigurationBackups(source,{stateDir:directory}).capture(),secret);}finally{source.close();}
 const body={file,secret};assert.equal((await req('auth/restore/preview',{method:'POST',body})).status,401);assert.equal((await req('auth/restore/preview',{method:'POST',body,session,csrf:false})).status,401);
 const preview=await req('auth/restore/preview',{method:'POST',body,session});assert.equal(preview.status,200);assert.equal(preview.data.users,1);assert.equal(store.db.prepare('SELECT count(*) n FROM users').get().n,0);
 assert.equal((await req('auth/restore/apply',{method:'POST',body:{...body,backupId:'local-copy',confirm:true},session})).status,400);
 await owner(req);assert.equal((await req('auth/restore/preview',{method:'POST',body,session})).status,401);
}));
test('initial restore applies the common validated snapshot, clears sessions and does not require creating a throwaway owner',()=>fixture(async({req,store,directory})=>{
 const bootstrap=await req('auth/session'),session={cookie:bootstrap.cookie,csrf:bootstrap.data.csrf},source=new Store(':memory:'),secret=generateBackupSecret();let file;
 try{const {Auth}=await import('../server/auth.js');await new Auth(source.db).create({username:'restored',password:'Restored fixture secret'},true);file=await encryptConfiguration(new ConfigurationBackups(source,{stateDir:directory}).capture(),secret);}finally{source.close();}
 const result=await req('auth/restore/apply',{method:'POST',body:{file,secret,confirm:true,restoreNetwork:false},session});assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.restarting,true);assert.equal(store.db.prepare('SELECT username FROM users').get().username,'restored');assert.equal(store.settings().setupPending,false);assert.equal(store.db.prepare('SELECT count(*) n FROM sessions').get().n,0);
},{maintenanceRuntime:{prepare:async()=>{},stop:async()=>{},restart:async()=>{}}}));

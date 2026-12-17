import {readFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {transaction} from './database.js';
import {replaceConfigurationFile} from './configuration-files.js';
import {HttpError} from './http.js';
const tables=['settings','dns_settings','network_settings','adguard_settings','filter_rule_state','route_groups'];
export const setupStateError=message=>new HttpError(409,message);
export function setupFingerprint(store){return createHash('sha256').update(JSON.stringify({tables:tables.map(table=>[table,store.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]),profiles:store.db.prepare('SELECT * FROM profiles ORDER BY id').all(),configs:store.db.prepare('SELECT * FROM profile_configs ORDER BY profile_id').all()})).digest('hex');}
function snapshot(store){return {tables:Object.fromEntries(tables.map(table=>[table,store.db.prepare('SELECT * FROM '+table).all()])),profiles:store.profiles().map(row=>({id:row.id,enabled:row.enabled}))};}
function restore(store,value){transaction(store.db,()=>{for(const table of tables){store.db.exec('DELETE FROM '+table);for(const row of value.tables[table]){const keys=Object.keys(row);store.db.prepare('INSERT INTO '+table+' ('+keys.join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...keys.map(key=>row[key]));}}for(const row of value.profiles)store.db.prepare('UPDATE profiles SET enabled=? WHERE id=?').run(Number(row.enabled),row.id);});}
// Only this private journal contains a pending snapshot/token. It is never
// returned by status, placed in a URL, or included in configuration exports.
export class SetupState{
 constructor({store,directory,restoreRuntime,verify,now=Date.now,confirmMs=90000,onState=()=>{}}){
  Object.assign(this,{store,restoreRuntime,verify,now,confirmMs,onState});mkdirSync(directory,{recursive:true,mode:0o700});this.path=join(directory,'setup-state.json');this.record=null;this.timer=null;this.prepared=new Map();
  try{this.record=JSON.parse(readFileSync(this.path,'utf8'));}catch(error){if(error.code!=='ENOENT')throw Error('Could not read setup recovery state.');}
  if(this.record && ['applying','awaiting-confirmation','rolling-back','recovery-failed'].includes(this.record.state)){restore(store,this.record.previous);this.recoveryNeeded=true;}
 }
 get pending(){return !!this.recoveryNeeded || ['applying','awaiting-confirmation','rolling-back','recovery-failed'].includes(this.record?.state);}
 save(){replaceConfigurationFile(this.path,JSON.stringify(this.record));this.onState(this.pending);}
 status(){return this.record?{id:this.record.id,state:this.record.state,stage:this.record.stage || null,deadline:this.record.deadline || null,backupId:this.record.backupId || null}:null;}
 prepare(plan){if(this.pending)throw setupStateError('Setup changes are awaiting confirmation.');const id=randomUUID();this.prepared.clear();this.prepared.set(id,{plan,base:setupFingerprint(this.store),expires:this.now()+600000});return {id,plan};}
 async apply(id,{backup,apply}){
  if(this.record?.id===id)return {...this.status(),...(this.record.state==='awaiting-confirmation'?{confirmation:this.record.token}:{})};
  if(this.pending)throw setupStateError('Setup changes are awaiting confirmation.');
  const item=this.prepared.get(id);if(!item || item.expires<this.now())throw setupStateError('The setup plan has expired. Review the settings again.');
  if(item.base!==setupFingerprint(this.store))throw setupStateError('Settings changed. Review the setup plan again.');
  const safety=await backup();if(item.base!==setupFingerprint(this.store))throw setupStateError('Settings changed. Review the setup plan again.');this.record={id,state:'applying',previous:snapshot(this.store),plan:item.plan,backupId:safety.id,token:randomBytes(32).toString('hex')};this.save();
  try{await apply(item.plan);if(!await this.verify())throw Error('Setup readiness could not be confirmed.');this.record.state='awaiting-confirmation';this.record.deadline=this.now()+this.confirmMs;this.save();this.timer=setTimeout(()=>this.rollback().catch(()=>{}),this.confirmMs);this.timer.unref?.();return {...this.status(),confirmation:this.record.token};}
  catch(error){await this.rollback();throw error;}
 }
 async confirm(id,token){if(this.record?.id===id && this.record.state==='completed')return this.status();if(this.record?.id!==id || this.record.state!=='awaiting-confirmation' || this.record.token!==token)throw setupStateError('Invalid setup confirmation.');const record=this.record,ready=await this.verify();if(record!==this.record || record.state!=='awaiting-confirmation')throw setupStateError('Invalid setup confirmation.');if(this.now()>record.deadline || !ready){await this.rollback();throw setupStateError('Setup readiness could not be confirmed.');}clearTimeout(this.timer);this.record={id,state:'completed',backupId:this.record.backupId};this.save();this.prepared.clear();return this.status();}
 rollback(){if(this.rollbackTask)return this.rollbackTask;this.rollbackTask=this.performRollback().finally(()=>{this.rollbackTask=null;});return this.rollbackTask;}
 async performRollback(){if(!this.pending)return this.status();clearTimeout(this.timer);const current=this.record;current.state='rolling-back';this.save();try{restore(this.store,current.previous);await this.restoreRuntime(current.previous,current.plan);this.recoveryNeeded=false;this.record={id:current.id,state:'rolled-back',backupId:current.backupId};this.save();}catch(error){current.state='recovery-failed';this.record=current;this.save();throw error;}return this.status();}
 async recover(){if(this.recoveryNeeded)await this.rollback();}
 clear(){clearTimeout(this.timer);this.record=null;this.prepared.clear();this.recoveryNeeded=false;this.save();}
 close(){clearTimeout(this.timer);}
}

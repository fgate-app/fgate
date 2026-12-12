import {fileURLToPath} from 'node:url';
import {runJsonWorker} from './json-worker.js';

// A derived revision counter tracks configuration writes only, not traffic,
// journal events or reads. It is deliberately excluded from portable backups.
export class RuleOverlapService {
 constructor(store,{run=runJsonWorker}={}){
  this.store=store;this.run=run;this.value={state:'idle',revision:-1,warnings:{}};
  store.db.exec(`CREATE TABLE IF NOT EXISTS rule_overlap_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL); INSERT OR IGNORE INTO rule_overlap_revision VALUES(1,1);
   CREATE TRIGGER IF NOT EXISTS rule_overlap_insert AFTER INSERT ON route_groups BEGIN UPDATE rule_overlap_revision SET revision=revision+1 WHERE id=1; END;
   CREATE TRIGGER IF NOT EXISTS rule_overlap_update AFTER UPDATE ON route_groups WHEN NEW.entries IS NOT OLD.entries OR NEW.domain_presets IS NOT OLD.domain_presets OR NEW.devices IS NOT OLD.devices OR NEW.route_id IS NOT OLD.route_id OR NEW.enabled IS NOT OLD.enabled OR NEW.position IS NOT OLD.position OR NEW.created_at IS NOT OLD.created_at BEGIN UPDATE rule_overlap_revision SET revision=revision+1 WHERE id=1; END;
   CREATE TRIGGER IF NOT EXISTS rule_overlap_delete AFTER DELETE ON route_groups BEGIN UPDATE rule_overlap_revision SET revision=revision+1 WHERE id=1; END;`);
 }
 revision(){return this.store.db.prepare('SELECT revision FROM rule_overlap_revision WHERE id=1').get().revision;}
 status({ready=true}={}){
  const revision=this.revision();if(this.closed)return {state:'unavailable',revision,warnings:{}};
  if(!ready){if(this.value.revision!==revision){this.controller?.abort();this.value={state:'idle',revision:-1,warnings:{}};}return {state:'waiting',revision,warnings:{}};}
  if(this.value.revision===revision && ['checking','ready','unavailable'].includes(this.value.state))return this.value;
  this.controller?.abort();const controller=this.controller=new AbortController();this.value={state:'checking',revision,warnings:{}};
  const path=this.store.databasePath,worker=fileURLToPath(new URL('./rule-overlap-worker.js',import.meta.url));
  const input=path?'':JSON.stringify({revision,rows:this.store.db.prepare('SELECT id,entries,domain_presets,devices,route_id,enabled FROM route_groups ORDER BY position,created_at DESC,rowid DESC').all()});
  const args=['--max-old-space-size=256',worker,...(path?[path]:[])];
  // Low-priority child work cannot block Node's HTTP event loop or packet routing.
  const command=['linux','darwin'].includes(process.platform)?'nice':process.execPath;
  const arguments_=command==='nice'?['-n','10',process.execPath,...args]:args;
  this.pending=this.run(command,arguments_,{input,signal:controller.signal,timeoutMs:15000,maxBytes:2097152}).then(({value,exitCode})=>{
   if(controller.signal.aborted || this.closed)return;
   if(this.revision()!==revision){this.value={state:'idle',revision:-1,warnings:{}};return;}
   if(exitCode!==0 || value?.revision!==revision){this.value={state:'unavailable',revision,warnings:{}};return;}
   this.value={state:'ready',revision,warnings:value.warnings || {},limited:!!value.limited};
  }).catch(()=>{if(!controller.signal.aborted&&!this.closed)this.value={state:'unavailable',revision,warnings:{}};});
  return this.value;
 }
 close(){this.closed=true;this.controller?.abort();}
}

import {unmatchedTrafficId} from '../shared/rule-traffic.js';
import {randomUUID} from 'node:crypto';
import {transaction} from './database.js';
export const trafficHistoryTables=['rule_traffic_history','rule_traffic_history_meta'];
const day=86400000,grain=900000;
export function validateTrafficBounds(value,now=Date.now()){
 let bounds;try{bounds=JSON.parse(value);}catch{throw Error('Invalid traffic history range.');}
 if(!Array.isArray(bounds) || bounds.length<2 || bounds.length>32 || bounds.some((time,index)=>!Number.isSafeInteger(time) || time%grain!==0 || time<now-32*day || time>now+26*3600000 || index>0 && (time<=bounds[index-1] || time-bounds[index-1]>26*3600000)) || bounds.at(-1)-bounds[0]>31*day)throw Error('Invalid traffic history range.');
 return bounds;
}
// Runtime aggregates, deliberately excluded from configuration backups. Only rule
// identities and byte counts are retained, never destinations or connection data.
export class RuleTrafficHistory {
 constructor(db,{now=Date.now,maxRows=200000,retentionMs=31*day,flushMs=60000}={}){
  Object.assign(this,{db,now,maxRows,retentionMs,flushMs});this.pending=new Map();this.cache=new Map();this.last=null;this.lastFlush=now();this.available=false;
  db.exec('CREATE TABLE IF NOT EXISTS rule_traffic_history (time INTEGER NOT NULL,rule_id TEXT NOT NULL,upload INTEGER NOT NULL,download INTEGER NOT NULL,PRIMARY KEY(time,rule_id)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS rule_traffic_history_meta (id INTEGER PRIMARY KEY CHECK(id=1),generation TEXT NOT NULL,started_at INTEGER,sampled_at INTEGER)');
  this.sync();
 }
 sync(){
  let meta=this.db.prepare('SELECT * FROM rule_traffic_history_meta WHERE id=1').get();
  if(!meta){this.db.prepare('INSERT INTO rule_traffic_history_meta(id,generation) VALUES(1,?)').run(randomUUID());meta=this.db.prepare('SELECT * FROM rule_traffic_history_meta WHERE id=1').get();}
  if(this.generation!==meta.generation){this.generation=meta.generation;this.pending.clear();this.cache.clear();this.last=null;this.available=false;this.sourceStartedAt=null;this.startedAt=meta.started_at;this.sampledAt=meta.sampled_at;}
 }
 observe(snapshot){
  this.sync();this.available=snapshot?.available===true;
  if(!this.available){if(this.now()-this.lastFlush>=this.flushMs)this.flush();return;}
  if(this.sourceStartedAt && snapshot.startedAt && this.sourceStartedAt!==snapshot.startedAt)this.last=null;
  this.sourceStartedAt=snapshot.startedAt;
  const time=this.now(),current=new Map();
  for(const kind of ['groups','devices'])for(const [id,value] of Object.entries(snapshot[kind] || {})){
   if(!/^[a-z0-9_-]{1,100}$/i.test(id))continue;
   const total={};for(const field of ['upload','download'])total[field]=Number.isSafeInteger(value?.[field]) && value[field]>=0?value[field]:0;
   current.set(kind+':'+id,total);
  }
  if(snapshot.unmatched){const value=snapshot.unmatched;current.set(unmatchedTrafficId,Object.fromEntries(['upload','download'].map(field=>[field,Number.isSafeInteger(value[field]) && value[field]>=0?value[field]:0])));}
  const previous=this.last;this.last=current;this.startedAt ??= time;this.sampledAt=time;
  for(const [key,total] of current){
   // Advance the baseline before any disk write. Retrying a failed flush must
   // not add the same observed delta to the pending batch a second time.
   if(!previous)continue;
   const old=previous.get(key) || {upload:0,download:0};
   const delta={upload:Math.max(0,total.upload-old.upload),download:Math.max(0,total.download-old.download)};
   if(!delta.upload && !delta.download)continue;
   const bucket=Math.floor(time/grain)*grain,entryKey=bucket+'\0'+key;
   if(!this.pending.has(entryKey) && this.pending.size>=4096)this.flush();
   if(!this.pending.has(entryKey) && this.pending.size>=4096)continue;
   const entry=this.pending.get(entryKey) || {time:bucket,id:key,upload:0,download:0};entry.upload+=delta.upload;entry.download+=delta.download;this.pending.set(entryKey,entry);
  }
  if(time-this.lastFlush>=this.flushMs)this.flush();
 }
 flush(){
  this.sync();const cutoff=Math.floor((this.now()-this.retentionMs)/grain)*grain;
  transaction(this.db,()=>{
   const add=this.db.prepare('INSERT INTO rule_traffic_history VALUES(?,?,?,?) ON CONFLICT(time,rule_id) DO UPDATE SET upload=upload+excluded.upload,download=download+excluded.download');
   for(const entry of this.pending.values())if(entry.time>=cutoff)add.run(entry.time,entry.id,entry.upload,entry.download);
   this.db.prepare('DELETE FROM rule_traffic_history WHERE time<?').run(cutoff);
   const excess=this.db.prepare('SELECT count(*) AS n FROM rule_traffic_history').get().n-this.maxRows;
   if(excess>0)this.db.prepare('DELETE FROM rule_traffic_history WHERE (time,rule_id) IN (SELECT time,rule_id FROM rule_traffic_history ORDER BY time,rule_id LIMIT ?)').run(excess);
   this.db.prepare('UPDATE rule_traffic_history_meta SET started_at=?,sampled_at=? WHERE id=1').run(this.startedAt??null,this.sampledAt??null);
  });
  this.pending.clear();this.cache.clear();this.lastFlush=this.now();
 }
 read(bounds){
  this.sync();const cacheKey=JSON.stringify(bounds),cutoff=this.now()-this.retentionMs;
  let rows=this.cache.get(cacheKey);
  if(!rows){
   const cases=bounds.slice(0,-1).map((_,index)=>'WHEN time>=? AND time<? THEN '+index).join(' '),parameters=bounds.slice(0,-1).flatMap((time,index)=>[time,bounds[index+1]]);
   rows=this.db.prepare(`SELECT CASE ${cases} END AS bucket,rule_id AS id,SUM(upload+download) AS bytes FROM rule_traffic_history WHERE time>=? AND time<? GROUP BY bucket,rule_id`).all(...parameters,Math.max(bounds[0],Math.floor(cutoff/grain)*grain),bounds.at(-1));
   if(this.cache.size>=6)this.cache.delete(this.cache.keys().next().value);this.cache.set(cacheKey,rows);
  }
  const buckets=bounds.slice(0,-1).map((time,index)=>({time,end:bounds[index+1],values:{}}));
  for(const row of rows)if(row.bucket!==null)buckets[row.bucket].values[row.id]=row.bytes;
  for(const entry of this.pending.values())if(entry.time>=cutoff){const index=bounds.findIndex((time,index)=>index<bounds.length-1 && entry.time>=time && entry.time<bounds[index+1]);if(index>=0)buckets[index].values[entry.id]=(buckets[index].values[entry.id] || 0)+entry.upload+entry.download;}
  return {available:this.available,startedAt:this.startedAt,sampledAt:this.sampledAt,retentionDays:31,buckets};
 }
}

// Present current forwarding rules separately. Preserve unmatched and retired
// rule bytes in Other, excluding cached/pending bytes from current Block rules.
export function readRuleTraffic(db,history,bounds){
 const rules=[...db.prepare("SELECT 'groups:'||id AS id,name FROM route_groups WHERE route_id IS NOT 'block' ORDER BY position,created_at").all(),...db.prepare("SELECT 'devices:'||id AS id,CASE WHEN name='' THEN identifier ELSE name END AS name FROM device_routes WHERE route_id IS NOT 'block' ORDER BY created_at").all()];
 const blocked=new Set([...db.prepare("SELECT 'groups:'||id AS id FROM route_groups WHERE route_id='block'").all(),...db.prepare("SELECT 'devices:'||id AS id FROM device_routes WHERE route_id='block'").all()].map(row=>row.id)),data=history.read(bounds);
 return {...data,rules,buckets:data.buckets.map(bucket=>({...bucket,values:Object.fromEntries(Object.entries(bucket.values).filter(([id])=>!blocked.has(id)))}))};
}

import {chmodSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {normalizeRouteEntry} from '../shared/route-preset-entries.js';

// SQLite iterators need an explicit reset even if next() throws (for example,
// SQLITE_BUSY); Array.from/for..of alone do not close a failing iterator.
function visitRows(statement,args,visit){
 const iterator=statement.iterate(...args);
 try{for(const row of iterator)visit(row);}finally{iterator.return();}
}

// This database is a disposable index. Portable backups continue to use catalog.json.
export function setupFilteringCatalog(snapshot){
 const lists={...snapshot.lists},presets=[...snapshot.presets];
 for(const [attribute,label] of [['ads','Advertising'],['telemetry','Trackers']]){
  const id='tracking--'+attribute,values=new Set(lists[id] || []);
  for(const preset of presets)if(preset.attribute===attribute)for(const entry of lists[preset.id] || [])values.add(entry);
  if(attribute==='ads')for(const entry of lists['category-ads-all'] || [])values.add(entry);
  if(!values.size)continue;lists[id]=[...values].sort();const index=presets.findIndex(row=>row.id===id),preset={id,label,kind:'tracking',hidden:true,count:values.size};if(index<0)presets.push(preset);else presets[index]=preset;
 }
 return {...snapshot,lists,presets,setupFiltersVersion:1};
}
export function writeCatalogDatabase(path,snapshot,signature){
 snapshot=setupFilteringCatalog(snapshot);
 const db=new DatabaseSync(path);
 try{
  chmodSync(path,0o600);
  db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-4096;
   CREATE TABLE metadata(value TEXT); CREATE TABLE presets(id TEXT PRIMARY KEY,value TEXT);
   CREATE TABLE members(preset TEXT,ordinal INTEGER,entry TEXT,PRIMARY KEY(preset,ordinal)) WITHOUT ROWID;
   CREATE TABLE short_search(character TEXT,preset TEXT,cidr INTEGER,original TEXT,PRIMARY KEY(character,preset,cidr)) WITHOUT ROWID;
   CREATE VIRTUAL TABLE search USING fts5(entry,preset UNINDEXED,original UNINDEXED,cidr UNINDEXED,tokenize='trigram'); BEGIN;`);
  const {lists,presets,...metadata}=snapshot;
  db.prepare('INSERT INTO metadata VALUES(?)').run(JSON.stringify({...metadata,signature,indexVersion:2}));
  const presetInsert=db.prepare('INSERT INTO presets VALUES(?,?)'),memberInsert=db.prepare('INSERT INTO members VALUES(?,?,?)'),searchInsert=db.prepare('INSERT INTO search(entry,preset,original,cidr) VALUES(?,?,?,?)');
  const shortInsert=db.prepare('INSERT INTO short_search VALUES(?,?,?,?)');
  for(const preset of presets){
   const {exclusions=[],...small}=preset,entries=lists[preset.id] || [];
   presetInsert.run(preset.id,JSON.stringify({...small,count:entries.length}));
   const characters=new Map();
   for(let i=0;i<entries.length;i++){
    const entry=entries[i];memberInsert.run(preset.id,i,entry);
    if(preset.hidden)continue;
    const text=entry.toLowerCase(),cidr=/^(?:[0-9.]+|[0-9a-f:]+)\/\d+$/i.test(entry)?1:0;
    searchInsert.run(text,preset.id,entry,cidr);
    for(const character of text)if(!characters.has(cidr+character))characters.set(cidr+character,{character,cidr,entry});
   }
   for(const {character,cidr,entry}of characters.values())shortInsert.run(character,preset.id,cidr,entry);
   for(let i=0;i<exclusions.length;i++)memberInsert.run('exclude:'+preset.id,i,exclusions[i]);
  }
  db.exec('COMMIT;');
 }finally{db.close();}
}
export function openCatalogDatabase(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('PRAGMA cache_size=-2048; PRAGMA mmap_size=0;');
  const metadata=JSON.parse(db.prepare('SELECT value FROM metadata').get().value);
  if(metadata.indexVersion!==2)throw new Error('Unsupported domain catalog index.');
  // Prepare the complete read schema once: a truncated/stale derived schema
  // must fail at open, not later while applying routes or rendering a response.
  const presetRows=db.prepare('SELECT value FROM presets ORDER BY rowid');
  const memberRows=db.prepare('SELECT entry FROM members WHERE preset=? ORDER BY ordinal');
  const shortRows=db.prepare('SELECT preset,original FROM short_search WHERE character=? AND cidr<=? ORDER BY cidr');
  const indexedRows=db.prepare("SELECT preset,min(rowid) AS first FROM search WHERE entry LIKE ? AND cidr<=? GROUP BY preset");
  const literalRows=db.prepare("SELECT preset,min(rowid) AS first FROM search WHERE entry LIKE ? ESCAPE '\\' AND cidr<=? GROUP BY preset");
  const matched=db.prepare('SELECT original FROM search WHERE rowid=?');
  const presets=[];visitRows(presetRows,[],row=>presets.push(JSON.parse(row.value)));
  // Iterate so a large selected list does not allocate a second array of row objects.
  const entries=id=>{const values=[];visitRows(memberRows,[id],row=>values.push(row.entry));return values;};
  return {metadata,presets,entries,close:()=>db.close(),search:query=>{
   const raw=String(query || '').trim().toLowerCase();if(!raw || raw.length>1024)return [];
   const q=normalizeRouteEntry(raw).toLowerCase(),hits=new Map();
   const numeric=/^[0-9a-f:./]+$/i.test(q) && /[0-9:./]/.test(q);
   if(q.length===1){
    visitRows(shortRows,[q,numeric?1:0],row=>{if(!hits.has(row.preset))hits.set(row.preset,row.original);});
   }else{
    // LIKE uses FTS5's disk trigram index for >=3 characters. ESCAPE keeps literal wildcards literal.
    const escaped=q.replace(/[\\%_]/g,'\\$&');
    const statement=q.length>=3&&!/[\\%_]/.test(q)?indexedRows:literalRows;
    const pattern=statement===indexedRows?q:escaped;
    visitRows(statement,['%'+pattern+'%',numeric?1:0],row=>hits.set(row.preset,matched.get(row.first).original));
   }
   return presets.filter(p=>!p.hidden&&p.count).map(p=>{
    const names=[p.id,String(p.label || '').toLowerCase()],rank=names.some(n=>n===raw)?0:names.some(n=>n.startsWith(raw))?1:names.some(n=>n.includes(raw))?2:hits.has(p.id)?3:4;
    return {id:p.id,label:p.label || p.id,combined:!!p.combined,kind:p.kind || 'service',count:p.count,match:hits.get(p.id) || null,rank};
   }).filter(p=>p.rank<4).sort((a,b)=>a.rank-b.rank || a.id.localeCompare(b.id)).map(({rank,...p})=>p);
  }};
 }catch(error){db.close();throw error;}
}

// Corruption/schema failures are recoverable because this index is derived.
// A busy database or an I/O/permission failure must not cause us to delete it.
export function isCatalogDatabaseError(error){
 return Number.isInteger(error?.errcode) && [1,11,17,26].includes(error.errcode & 255);
}

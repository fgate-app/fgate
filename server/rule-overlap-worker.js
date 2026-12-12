import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {analyzeRuleOverlaps} from '../shared/rule-overlaps.js';
const path=process.argv[2];let snapshot;
if(path){const db=new DatabaseSync(path,{readOnly:true});try{db.exec('PRAGMA cache_size=-1024; PRAGMA mmap_size=0; BEGIN');const revision=db.prepare('SELECT revision FROM rule_overlap_revision WHERE id=1').get().revision;const rows=db.prepare('SELECT id,entries,domain_presets,devices,route_id,enabled FROM route_groups ORDER BY position,created_at DESC,rowid DESC').all();snapshot={revision,rows};db.exec('COMMIT');}finally{db.close();}}
else snapshot=JSON.parse(readFileSync(0,'utf8'));
const groups=snapshot.rows.map(row=>({id:row.id,manualEntries:JSON.parse(row.entries),presets:JSON.parse(row.domain_presets),devices:JSON.parse(row.devices || '[]'),routeId:row.route_id,enabled:row.enabled!==0}));
if(groups.some(group=>group.presets.some(preset=>!Array.isArray(preset.entries))))throw Error('Compiled rule data is incomplete.');
process.stdout.write(JSON.stringify({revision:snapshot.revision,...analyzeRuleOverlaps(groups)}));

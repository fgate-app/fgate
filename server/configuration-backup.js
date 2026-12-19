import {DEVICE_TRACKING_LIMIT} from '../shared/device-tracking.js';
import {validateConfigurationRepositories,validateConfigurationProfiles,CONFIGURATION_SECRET_TABLES as SECRET_TABLES} from './configuration-repositories.js';
import {validateSectionAccess,fullAdministrator} from '../shared/section-access.js';
import {trafficHistoryTables} from './rule-traffic-history.js';
import {validateTrafficPreferences} from '../shared/traffic-preferences.js';
import {validateTransit} from '../shared/network-transit.js';
import {normalizeGroupHealth} from '../shared/group-health.js';
import {validateGroupSelection,normalizeGroupSelection} from '../shared/group-selection.js';
import {UPDATE_SOURCE_FILE,parseUpdateSource} from '../shared/update-source.js';
import {isRegionalGroup,normalizeRegionSettings} from '../shared/geography.js';
import {AUTO_GROUP_ID,isAutoGroup,normalizeAutoSettings} from '../shared/auto-group.js';
import {normalizeDnsPolicy} from '../shared/adguard-policy.js';
import {normalizeRuleDevices,validateRuleDevicePolicy} from '../shared/rule-devices.js';
import {isIP} from 'node:net';
import {replaceConfigurationFile,beginConfigurationFiles,commitConfigurationFiles,finishConfigurationFiles,recoverConfigurationFiles,CONFIGURATION_FILES} from './configuration-files.js';
import {telegramRepository,readTelegram,writeTelegram,normalizeTelegram} from './telegram-settings.js';
import {expandConnectionGroup} from '../shared/connection-groups.js';
import {CATALOG_FILE,configurationCatalog,compactConfigurationCatalog,mergeConfigurationCatalog} from './configuration-catalog.js';
import {randomBytes,randomUUID,createCipheriv,createDecipheriv} from 'node:crypto';
import {boundedScrypt as scrypt} from './scrypt-budget.js';
import {mkdirSync,readFileSync,writeFileSync,readdirSync,unlinkSync,lstatSync,statfsSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {Store,normalizeTransitClientName} from './store.js';
import {Auth} from './auth.js';
import {AccessPointRepository} from './access-points/repository.js';
import {transaction} from './database.js';
import {readRoutePresets,hydrateSavedRoutePresets} from './route-presets.js';
import {HttpError} from './http.js';
const TABLES=['profiles','settings','profile_configs','dns_settings','zapret_settings','filter_rule_state','network_settings','route_groups','device_routes','local_routes','adguard_settings','static_leases','transit_client_names','device_tracking','connection_groups','users'];
const FILES=CONFIGURATION_FILES;
export const BACKUP_LIMIT=64*1024*1024;
const fail=(message,status=400)=>new HttpError(status,message);
export const generateBackupSecret=()=>randomBytes(32).toString('base64url');
function secretBytes(secret){if(typeof secret!=='string'||secret.length<16||secret.length>256)throw fail('The encryption secret must be 16–256 characters.');return secret;}
function base64(value,length){
 if(typeof value!=='string'||value.length%4!==0||/[^A-Za-z0-9+/=]/.test(value))throw fail('Invalid configuration file.');
 const bytes=Buffer.from(value,'base64');
 if(bytes.toString('base64')!==value||(length!==undefined && bytes.length!==length))throw fail('Invalid configuration file.');
 return bytes;
}
export async function encryptConfiguration(snapshot,secret){
 secretBytes(secret);const plain=Buffer.from(JSON.stringify(snapshot));if(plain.length>BACKUP_LIMIT)throw fail('Configuration file is too large.',413);
 const salt=randomBytes(32),iv=randomBytes(12),key=await scrypt(secret,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 try{const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('FreedomGate configuration v1'));
 return {format:'freedomgate-configuration',version:1,kdf:'scrypt-32768-8-1',salt:salt.toString('base64'),iv:iv.toString('base64'),data:Buffer.concat([cipher.update(plain),cipher.final()]).toString('base64'),tag:cipher.getAuthTag().toString('base64')};
 }finally{key.fill(0);plain.fill(0);}
}
export async function decryptConfiguration(file,secret){
 secretBytes(secret);if(!file||file.format!=='freedomgate-configuration'||file.version!==1||file.kdf!=='scrypt-32768-8-1')throw fail('Unsupported configuration file version.');
 if(typeof file.data!=='string'||file.data.length>Math.ceil(BACKUP_LIMIT/3)*4)throw fail('Configuration file is too large.',413);
 const salt=base64(file.salt,32),iv=base64(file.iv,12),tag=base64(file.tag,16),data=base64(file.data);
 const key=await scrypt(secret,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});let plain;
 try{const cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('FreedomGate configuration v1'));cipher.setAuthTag(tag);plain=Buffer.concat([cipher.update(data),cipher.final()]);return JSON.parse(plain.toString('utf8'));}
 catch{throw fail('The encryption secret is incorrect or the configuration file is damaged.');}finally{key.fill(0);plain?.fill(0);}
}
const existsTable=(db,table)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
const ownerAccessRows=rows=>rows.map(row=>row.is_owner===1?{...row,section_access:'{}'}:row);
const readTables=(db,tables)=>Object.fromEntries(tables.map(table=>[table,existsTable(db,table)?db.prepare(`SELECT * FROM ${table}`).all().map(row=>({...row})):[]]));
export class ConfigurationBackups{
 constructor(store,{stateDir=process.env.FREEDOMGATE_STATE_DIR||dirname(process.env.FREEDOMGATE_DB||'.data/freedomgate.sqlite')}={}){this.store=store;this.stateDir=stateDir;this.folder=join(stateDir,'configuration-backups');}
 repository(table){return new AccessPointRepository(this.store.db,{stateDir:this.stateDir,table,present:value=>value});}
 networkSnapshot(){return readTables(this.store.db,['network_settings','static_leases']);}
 capture(){
  const tables=readTables(this.store.db,TABLES);tables.users=ownerAccessRows(tables.users);
  const repositories=Object.fromEntries(SECRET_TABLES.map(table=>[table,existsTable(this.store.db,table)?this.repository(table).all():[]]));
  const files={};for(const file of FILES){try{const path=join(this.stateDir,file);if(!lstatSync(path).isFile())throw fail('Invalid configuration state.',500);if(lstatSync(path).size>BACKUP_LIMIT)throw fail('Configuration file is too large.',413);files[file]=readFileSync(path).toString('base64');}catch(error){if(error.code!=='ENOENT')throw error;}}
  if(files[UPDATE_SOURCE_FILE]===undefined)files[UPDATE_SOURCE_FILE]=Buffer.from(JSON.stringify({channel:'release'})).toString('base64');
  try{parseUpdateSource(Buffer.from(files[UPDATE_SOURCE_FILE],'base64').toString('utf8'));}catch{throw fail('Invalid system update source configuration.',500);}
  return this.portable({format:'freedomgate-snapshot',version:2,createdAt:new Date().toISOString(),tables,repositories,files,telegram:readTelegram(telegramRepository(this.store,this.stateDir))});
 }
 // Lists are stored once as module data; route groups carry only stable references.
 portable(snapshot){
  const files={...snapshot.files};let catalog=null;
  if(files[CATALOG_FILE]){
   try{catalog=configurationCatalog(JSON.parse(base64(files[CATALOG_FILE]).toString('utf8')));}catch{throw fail('Invalid configuration file.');}
  }
  const selected=compactConfigurationCatalog(snapshot.tables.route_groups,catalog,snapshot.createdAt);
  delete files[CATALOG_FILE];
  if(selected.catalog)files[CATALOG_FILE]=Buffer.from(JSON.stringify(selected.catalog)).toString('base64');
  return {...snapshot,version:2,tables:{...snapshot.tables,route_groups:selected.groups},files};
 }
 validate(snapshot,{factory=false}={}){
  if(!snapshot||snapshot.format!=='freedomgate-snapshot'||![1,2].includes(snapshot.version)||!snapshot.tables||!snapshot.repositories||!snapshot.files)throw fail('Invalid configuration file.');
  if(Object.keys(snapshot.tables).some(t=>!TABLES.includes(t))||Object.keys(snapshot.repositories).some(t=>!SECRET_TABLES.includes(t))||Object.keys(snapshot.files).some(f=>!FILES.includes(f)))throw fail('Unsupported configuration file contents.');
  snapshot.repositories.geph_credentials ??= [];
  if(snapshot.tables.transit_client_names===undefined)snapshot.tables.transit_client_names=[];
  if(snapshot.tables.device_tracking===undefined)snapshot.tables.device_tracking=[];
  if(snapshot.telegram!==undefined)normalizeTelegram({...snapshot.telegram,enabled:false});
  const temp=new Store(':memory:');new Auth(temp.db);
  try{
   for(const table of TABLES){const rows=snapshot.tables[table];if(!Array.isArray(rows)||rows.length>100000)throw fail('Invalid configuration file.');const columns=temp.db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name);
    for(const row of rows)if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(c=>!columns.includes(c))||Object.values(row).some(v=>v!==null&&!['string','number'].includes(typeof v)))throw fail('Invalid configuration file.');
   }
   const jsonFields={settings:['value'],dns_settings:['value'],zapret_settings:['value'],filter_rule_state:['value'],network_settings:['value'],route_groups:['entries','dns_policy','domain_presets','devices'],adguard_settings:['value'],connection_groups:['members','region_settings','selection_settings','health_settings']};
   if(snapshot.tables.settings.length!==1)throw fail('Invalid configuration file.');
   for(const [table,fields]of Object.entries(jsonFields))for(const row of snapshot.tables[table])for(const field of fields)if(row[field]!==undefined){
    const parsed=JSON.parse(row[field]),array=['entries','domain_presets','members','devices'].includes(field);
    if(array?!Array.isArray(parsed):!parsed || typeof parsed!=='object' || Array.isArray(parsed))throw fail('Invalid configuration file.');
   }
   for(const row of snapshot.tables.route_groups){
    validateRuleDevicePolicy(normalizeRuleDevices(JSON.parse(row.devices || '[]'),isIP),normalizeDnsPolicy({...JSON.parse(row.dns_policy || '{}'),routeId:row.route_id}));
    const refs=JSON.parse(row.domain_presets || '[]');
    if(!Array.isArray(refs)||refs.length>64||readRoutePresets(row.domain_presets).length!==refs.length||new Set(refs.map(ref=>ref.id)).size!==refs.length)throw fail('Invalid configuration file.');
   }
   for(const row of snapshot.tables.transit_client_names){const value=normalizeTransitClientName(row);if(!value.hostname || value.ip!==row.ip || value.hostname!==row.hostname)throw fail('Invalid configuration file.');}
   if(snapshot.tables.device_tracking.length>DEVICE_TRACKING_LIMIT)throw fail('Invalid device tracking configuration.');
   for(const row of snapshot.tables.device_tracking){
    const valid=row.kind==='local'?/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(row.identifier):row.kind==='transit' && isIP(row.identifier)===4;
    if(!valid || row.id!==(row.kind==='local'?'mac:':'ip:')+row.identifier)throw fail('Invalid device tracking configuration.');
   }
   snapshot.tables.users=ownerAccessRows(snapshot.tables.users);
   for(const row of snapshot.tables.users){if(row.dashboard_preferences!==undefined && row.dashboard_preferences!=='{}')validateTrafficPreferences(JSON.parse(row.dashboard_preferences));}
   const ownershipRows=snapshot.tables.users.filter(row=>Object.hasOwn(row,'is_owner'));
   if(ownershipRows.length && (ownershipRows.length!==snapshot.tables.users.length || ownershipRows.some(row=>![0,1].includes(row.is_owner)) || ownershipRows.filter(row=>row.is_owner===1).length!==1 || ownershipRows.some(row=>row.is_owner===1 && row.role!=='admin')))throw fail('Invalid system owner in configuration.');
   for(const row of snapshot.tables.users)if(row.section_access!==undefined)validateSectionAccess(row.role,JSON.parse(row.section_access));
   for(const row of snapshot.tables.users)if(!/^[a-f0-9]{32}$/.test(row.id)||!['admin','operator','viewer'].includes(row.role)||! /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(row.password_hash))throw fail('Invalid configuration file.');
   const gatewayMap=new Map(snapshot.tables.profiles.map(row=>[row.id,row.gateway_id]));
   for(const id of gatewayMap.keys()){const visited=new Set();let current=id;while(current){if(visited.has(current))throw fail('Invalid gateway references in configuration.');visited.add(current);current=gatewayMap.get(current);}}
   const validateGateway=validateConfigurationProfiles(snapshot.tables);
   this.writeTables(temp.db,snapshot.tables);
   const normalizedUsers=new Auth(temp.db).users(),ownerId=normalizedUsers.find(user=>user.isOwner)?.id;for(const row of snapshot.tables.users)row.is_owner=Number(row.id===ownerId);
   if(!factory&&(!ownerId || !normalizedUsers.some(fullAdministrator)))throw fail('The configuration must contain an active administrator.');
   const ids=new Set(snapshot.tables.profiles.map(r=>r.id)),groups=new Set(snapshot.tables.connection_groups.map(r=>r.id));
   for(const row of snapshot.tables.network_settings){const transit=validateTransit(JSON.parse(row.value).transit,{checkInterfaces:false});if(transit.enabled && !ids.has(transit.routeId) && !groups.has(transit.routeId))throw fail('Invalid transit gateway reference.');}
   if([...groups].some(id=>ids.has(id)))throw fail('Invalid gateway references in configuration.');
   const gephProfiles=snapshot.tables.profiles.filter(row=>row.engine==='geph');
   if(gephProfiles.length>1 || gephProfiles.some(row=>row.builtin!==1 || row.protocol!=='geph' || row.name!=='Geph' || !/^[A-Za-z0-9_-]{1,80}$/.test(row.id)))throw fail('Invalid Geph gateway in configuration.');
   for(const row of gephProfiles)row.enabled=0;
   for(const row of snapshot.tables.profiles)if(row.gateway_id&&!ids.has(row.gateway_id))throw fail('Invalid gateway references in configuration.');
   for(const row of snapshot.tables.profile_configs)if(!ids.has(row.profile_id))throw fail('Invalid gateway references in configuration.');
   for(const row of snapshot.tables.connection_groups){normalizeGroupHealth(JSON.parse(row.health_settings || '{}'));if(!['manual','region'].includes(row.kind || 'manual') || row.kind==='region' && row.builtin)throw fail('Invalid gateway group type.');if(row.enabled!==undefined && ![0,1].includes(row.enabled))throw fail('Invalid gateway group state.');if(row.builtin && (row.id!==AUTO_GROUP_ID || row.name!=='Auto' || row.members!=='[]'))throw fail('Invalid automatic gateway group.');if(row.id===AUTO_GROUP_ID){if(row.builtin!==1)throw fail('Invalid automatic gateway group.');normalizeAutoSettings(JSON.parse(row.auto_settings || '{}'));}}
   const nestedGroups=snapshot.tables.connection_groups.map(row=>({...row,...(row.id===AUTO_GROUP_ID?{autoSettings:normalizeAutoSettings(JSON.parse(row.auto_settings || '{}'))}:{}),selection:normalizeGroupSelection(JSON.parse(row.selection_settings || '{}')),members:JSON.parse(row.members),enabled:row.enabled!==0,...(row.kind==='region'?{regionSettings:normalizeRegionSettings(JSON.parse(row.region_settings || '{}'))}:{})}));
   for(const row of nestedGroups){validateGroupSelection(row,nestedGroups,snapshot.tables.profiles);if(isRegionalGroup(row) && (row.members.length || row.regionSettings.fallbackId && !ids.has(row.regionSettings.fallbackId) && !groups.has(row.regionSettings.fallbackId)))throw fail('Invalid regional gateway references.');if(!Array.isArray(row.members)||(!row.members.length && !isAutoGroup(row) && !isRegionalGroup(row))||row.members.length>100||row.members.some(id=>typeof id!=='string'||(!ids.has(id)&&!groups.has(id))))throw fail('Invalid gateway references in configuration.');expandConnectionGroup(nestedGroups,row.id,{rejectCycles:true});}
   for(const row of [...snapshot.tables.route_groups,...snapshot.tables.device_routes])if(row.route_id&&!['block','direct','reject'].includes(row.route_id)&&!ids.has(row.route_id)&&!groups.has(row.route_id))throw fail('Invalid gateway references in configuration.');
   snapshot.repositories=validateConfigurationRepositories(snapshot.repositories,snapshot.tables,{validateGateway});
   for(const row of snapshot.repositories.geph_credentials)if(!snapshot.tables.profiles.some(profile=>profile.id===row.id && profile.engine==='geph') || typeof row.secrets?.key!=='string' || !row.secrets.key.trim() || row.secrets.key.length>512 || /[\x00-\x1f\x7f]/.test(row.secrets.key))throw fail('Invalid Geph account key in configuration.');
   for(const value of Object.values(snapshot.files))base64(value);
   snapshot.files[UPDATE_SOURCE_FILE]=Buffer.from(JSON.stringify({channel:snapshot.files[UPDATE_SOURCE_FILE]===undefined?'release':parseUpdateSource(base64(snapshot.files[UPDATE_SOURCE_FILE]).toString('utf8'))})).toString('base64');
  }catch(error){if(error instanceof HttpError)throw error;throw fail('Invalid configuration file.');}finally{temp.close();}
  return this.portable(snapshot);
 }
 writeTables(db,tables){for(const table of [...TABLES].reverse())db.exec(`DELETE FROM ${table}`);for(const table of TABLES)for(const row of tables[table]){const columns=Object.keys(row);db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})`).run(...columns.map(c=>row[c]));}}
 apply(snapshot){
  recoverConfigurationFiles(this.store.db,this.stateDir);
  const telegramRepo=telegramRepository(this.store,this.stateDir);
  const previous={};for(const file of FILES){try{previous[file]=readFileSync(join(this.stateDir,file));}catch(error){if(error.code!=='ENOENT')throw error;previous[file]=null;}}
  let routingCatalog=null;
  if(snapshot.files[CATALOG_FILE]!==undefined){const saved=configurationCatalog(JSON.parse(base64(snapshot.files[CATALOG_FILE]).toString('utf8')));let local;try{local=JSON.parse(previous[CATALOG_FILE]?.toString('utf8') || 'null');}catch{}routingCatalog=mergeConfigurationCatalog(saved,local);}
  const tables={...snapshot.tables,route_groups:hydrateSavedRoutePresets(snapshot.tables.route_groups,routingCatalog)};
  const journal=beginConfigurationFiles(this.store.db,this.stateDir,previous);
  const changed=[];
  const writeFile=(file,bytes)=>{changed.push(file);replaceConfigurationFile(join(this.stateDir,file),bytes);};
  try{transaction(this.store.db,()=>{this.writeTables(this.store.db,tables);writeTelegram(telegramRepo,{...(snapshot.telegram || {}),enabled:false});if(existsTable(this.store.db,'telegram_delivery'))this.store.db.exec('DELETE FROM telegram_delivery');for(const table of SECRET_TABLES){const repo=this.repository(table);this.store.db.exec(`DELETE FROM ${table}`);for(const row of snapshot.repositories[table])repo.save(row);}this.store.db.exec('DELETE FROM sessions');for(const table of ['api_tokens','api_operations'])if(existsTable(this.store.db,table))this.store.db.exec(`DELETE FROM ${table}`);for(const table of ['access_point_traffic','events','system_journal_state',...trafficHistoryTables])if(existsTable(this.store.db,table))this.store.db.exec(`DELETE FROM ${table}`);for(const file of FILES){
     // The catalogue is module data: keep the target installation and add missing saved lists.
     if(file==='domain-lists/catalog.json'){
      if(snapshot.files[file]!==undefined){
       const saved=configurationCatalog(JSON.parse(base64(snapshot.files[file]).toString('utf8')));let local;
       try{local=JSON.parse(previous[file]?.toString('utf8') || 'null');}catch{}
       const merged=mergeConfigurationCatalog(saved,local);
       if(merged===local)continue;
       writeFile(file,Buffer.from(JSON.stringify(merged)));
      }
      continue;
     }
     writeFile(file,snapshot.files[file]===undefined?null:base64(snapshot.files[file]));
    }this.store.ensureAutoGroup();this.store.migrateRouteOrder();this.store.refreshDomainPresets();commitConfigurationFiles(this.store.db,journal);});}
  catch(error){
   let rollbackFailed=false;for(const file of [...new Set(changed)].reverse())try{replaceConfigurationFile(join(this.stateDir,file),previous[file]);}catch{rollbackFailed=true;}
   if(!rollbackFailed)try{finishConfigurationFiles(this.stateDir);}catch{rollbackFailed=true;}
   if(rollbackFailed)throw fail('Configuration restore failed and some files could not be rolled back. Use the safety backup to recover.',500);
   throw error;
  }
  try{finishConfigurationFiles(this.stateDir);}catch{} // A committed marker makes cleanup safe to retry at startup.
  // Restore happens after stopping managed processes. Session tokens are runtime
  // data, never a substitute for the restored (or reset) encrypted account key.
  try{rmSync(join(this.stateDir,'geph'),{recursive:true,force:true});}catch{console.error('FreedomGate: restored Geph runtime cache cleanup failed.');}
 }
 factory(){const temp=new Store(':memory:');new Auth(temp.db);try{const snapshot={format:'freedomgate-snapshot',version:1,createdAt:new Date().toISOString(),tables:Object.fromEntries(TABLES.map(t=>[t,temp.db.prepare(`SELECT * FROM ${t}`).all()])),repositories:Object.fromEntries(SECRET_TABLES.map(t=>[t,[]])),files:{}};return this.validate(snapshot,{factory:true});}finally{temp.close();}}
 localSecret({create=false}={}){
  const path=join(this.folder,'backup.key');
  try{const info=lstatSync(path);if(!info.isFile() || info.size!==43)throw fail('Invalid backup file.');const secret=readFileSync(path,'utf8');if(!/^[A-Za-z0-9_-]{43}$/.test(secret))throw fail('Invalid backup file.');return secret;}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(!create || this.list().length)throw fail('The local backup key is missing. Recover the key or delete unreadable local copies before trying again.',503);
  mkdirSync(this.folder,{recursive:true,mode:0o700});try{writeFileSync(path,generateBackupSecret(),{mode:0o600,flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
  return this.localSecret();
 }
 path(id){if(!/^[a-f0-9-]{36}$/.test(id))throw fail('Backup not found.',404);return join(this.folder,id+'.fgbackup');}
 list(){try{return readdirSync(this.folder).filter(f=>/^[a-f0-9-]{36}\.fgbackup$/.test(f)).map(file=>{const stat=lstatSync(join(this.folder,file));if(!stat.isFile())throw fail('Invalid backup file.');return {id:file.slice(0,-9),createdAt:stat.mtime.toISOString(),size:stat.size};}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}catch(error){if(error.code==='ENOENT')return [];throw error;}}
 checkLimit(){if(this.list().length>=20)throw fail('The backup limit has been reached. Delete an old backup first.',409);}
 async create(){this.checkLimit();const id=randomUUID(),file=await encryptConfiguration(this.capture(),this.localSecret({create:true}));this.checkLimit();const data=JSON.stringify(file),space=statfsSync(this.folder);if(space.bavail*space.bsize<Buffer.byteLength(data)+16*1024*1024)throw fail('Not enough space to save a configuration backup.',507);replaceConfigurationFile(this.path(id),data);return this.list().find(row=>row.id===id);}
 async read(id){let file;try{const path=this.path(id);if(!lstatSync(path).isFile()||lstatSync(path).size>90*1024*1024)throw fail('Invalid backup file.');file=JSON.parse(readFileSync(path,'utf8'));}catch(error){if(error.code==='ENOENT')throw fail('Backup not found.',404);if(error instanceof SyntaxError)throw fail('Invalid backup file.');throw error;}return this.validate(await decryptConfiguration(file,this.localSecret()));}
 remove(id){try{unlinkSync(this.path(id));}catch(error){if(error.code==='ENOENT')throw fail('Backup not found.',404);throw error;}}
}

import {normalizeTorSettings} from '../shared/tor.js';
import {isIP} from 'node:net';
import {normalizeServer,normalizeRealityName} from './access-points/model.js';
import {MANAGED_ID,normalizeCloudAddress} from './access-points/managed.js';
import {fingerprint} from './access-points/ssh.js';
import {normalizeDeployment,sshCredentials} from './gateway-deployments/model.js';
import {subscriptionSettings} from './subscription-settings.js';
import {resourceUrl} from './resource-fetch.js';
import {gatewayEditor} from './gateway-editor.js';
import {manualConfig} from '../shared/manual-gateway.js';
import {normalizeMihomoProxy} from '../shared/mihomo-proxy.js';
import {normalizeNativeProxy} from './gateway-config.js';
import {validCloudSsh,validEd25519Key} from './cloud/ssh-policy.js';
export const CONFIGURATION_SECRET_TABLES=Object.freeze(['access_points','gateway_deployments','gateway_subscriptions','geph_credentials']);
const invalid=()=>{throw Error('Invalid configuration contents.');};
const object=value=>{if(!value || typeof value!=='object' || Array.isArray(value))invalid();return value;};
const text=(value,max=8192)=>{if(typeof value!=='string' || !value.trim() || value.length>max)invalid();return value;};
const uuid=value=>{if(typeof value!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))invalid();};
const identifier=value=>{if(typeof value!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value))invalid();return value;};
const optionalText=(value,max)=>{if(value!==undefined && value!==null && value!=='')text(value,max);};
const boolean=value=>{if(value!==undefined && typeof value!=='boolean')invalid();};
const timestamp=value=>{if(value!==undefined && value!==null && (typeof value!=='string' || !Number.isFinite(Date.parse(value))))invalid();};
const unique=(rows,key)=>{if(!Array.isArray(rows)||rows.length>100000 || new Set(rows.map(row=>object(row)[key])).size!==rows.length)invalid();};
const secretText=(value,max)=>{if(typeof value!=='string' || !value.length || value.length>max || value.includes('\0'))invalid();};
function sshIdentity(row){
 if(fingerprint(row.hostKey)!==row.fingerprint)invalid();
 const {sshKey,sshPassphrase}=row.secrets;
 if(sshPassphrase!==undefined && (typeof sshPassphrase!=='string' || sshPassphrase.length>1024 || sshPassphrase.includes('\0')))invalid();
 if(sshKey!==undefined && sshKey!==null && sshKey!=='')sshCredentials({hostKey:row.hostKey,fingerprint:row.fingerprint,sshKey,sshPassphrase});
}
function reality(secrets,required=false){
 const keys=['realityPrivate','realityPublic','shortId'];
 if(required || keys.some(key=>secrets[key]!==undefined)){
  for(const key of keys.slice(0,2))if(typeof secrets[key]!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(secrets[key]))invalid();
  if(typeof secrets.shortId!=='string' || !/^[a-fA-F0-9]{2,16}$/.test(secrets.shortId) || secrets.shortId.length%2)invalid();
 }
}
function point(row){
 object(row.secrets);text(row.name,100);boolean(row.enabled);boolean(row.managed);unique(row.clients,'id');if(row.clients.length>100)invalid();
 if(!['vless','shadowsocks'].includes(row.protocol))invalid();
 for(const client of row.clients){identifier(client.id);if(row.protocol==='vless' || row.vlessPort!==undefined)uuid(client.id);text(client.name,100);boolean(client.enabled);timestamp(client.createdAt);client.enabled=client.enabled!==false;if(row.protocol==='shadowsocks')secretText(client.password,256);}
 if(row.managed){
  if(row.id!==MANAGED_ID || row.protocol!=='shadowsocks')invalid();
  uuid(row.secrets.instanceId);if(!/^[a-f0-9]{64}$/i.test(row.secrets.credential))invalid();
  if(row.cloudAddress)row.cloudAddress=normalizeCloudAddress(row.cloudAddress);
  if(row.secrets.cloudAccessToken!==undefined && !/^[A-Za-z0-9_-]{32,256}$/.test(row.secrets.cloudAccessToken))invalid();
  if(row.host!==undefined && !isIP(row.host))invalid();
  for(const field of ['publicPort','transportPort','vlessPort'])if(row[field]!==undefined && (!Number.isInteger(row[field]) || row[field]<1024 || row[field]>65535))invalid();
  const ports=[row.publicPort,row.transportPort,row.vlessPort].filter(value=>value!==undefined);if(new Set(ports).size!==ports.length)invalid();
  if(row.secrets.cloudSsh!==undefined && !validCloudSsh(row.secrets.cloudSsh,row.secrets.instanceId))invalid();
  for(const key of ['cloudSshPublicKey','cloudSshRegisteredKey'])if(row.secrets[key]!==undefined && !validEd25519Key(row.secrets[key]))invalid();
  if(row.secrets.cloudSshPrivateKey!==undefined){secretText(row.secrets.cloudSshPrivateKey,32768);if(!row.secrets.cloudSshPrivateKey.includes('PRIVATE KEY-----'))invalid();if(!validEd25519Key(row.secrets.cloudSshPublicKey))invalid();}
 }else{const settings=normalizeServer(row);if(row.protocol!==settings.protocol)invalid();Object.assign(row,settings);sshIdentity(row);}
 reality(row.secrets,!row.managed && row.protocol==='vless');
 if(row.serverName!==undefined && row.serverName!==null)row.serverName=normalizeRealityName(row.serverName);
 if(row.secrets.token!==undefined && !/^[a-f0-9]{64}$/i.test(row.secrets.token))invalid();
 if(row.secrets.tlsCert!==undefined){secretText(row.secrets.tlsCert,65536);if(!row.secrets.tlsCert.startsWith('-----BEGIN CERTIFICATE-----'))invalid();}
 if(!row.managed && !row.secrets.token)invalid();
 return row;
}
function deployment(row,profiles){
 object(row.secrets);Object.assign(row,normalizeDeployment(row));sshIdentity(row);reality(row.secrets,row.protocol==='vless');
 if(row.protocol==='vless')uuid(row.secrets.clientId);
 if(row.protocol==='shadowsocks')secretText(row.secrets.password,256);
 if(row.profileId!==undefined && row.profileId!==null){identifier(row.profileId);const profile=profiles.get(row.profileId);if(profile?.builtin)invalid();if(!profile)row.profileId=null;}
 return row;
}
const externalEngines=new Set(['outline','socks5','xray','mihomo']);
const moduleEngines=new Set(['tor','lantern','geph']);
const engines=new Set([...externalEngines,...moduleEngines,'direct','zapret']);
function profileMetadata(profile){
 object(profile);identifier(profile.id);text(profile.name,100);text(profile.protocol,100);
 for(const key of ['builtin','enabled','dpi_bypass'])if(profile[key]!==undefined && ![0,1].includes(profile[key]))invalid();
}
function parseGatewayPayload(snapshot){
 const {profile,config}=snapshot,engine=config.engine;
 if(engine==='direct'){if(Object.keys(object(JSON.parse(config.config))).length)invalid();return engine;}
 if(engine==='tor'){normalizeTorSettings(JSON.parse(config.config));return engine;}
 if(engine==='lantern' || engine==='geph'){
  const value=object(JSON.parse(config.config));if(engine==='geph' && value.keyRevision!==undefined)text(value.keyRevision,128);return engine;
 }
 if(engine==='mihomo'){const saved=JSON.parse(config.config);if(saved?.mihomo)normalizeMihomoProxy(saved.mihomo);else normalizeNativeProxy(saved);}
 if((engine==='socks5' || engine==='zapret') && !/^socks5?:\/\//i.test(config.config))invalid();
 const editor=gatewayEditor(engine==='zapret'?{profile:{...profile,builtin:0,engine:'socks5'},config:{...config,engine:'socks5'}}:snapshot);
 if(engine==='socks5' || engine==='zapret')manualConfig('socks5',editor.fields);
 return engine==='zapret'?engine:editor.type;
}
// Per validation call only: retain original string keys, not copied payloads.
export function createConfigurationGatewayValidator({parse=parseGatewayPayload}={}){
 const cache=new Map();
 return (snapshot,expectedType,{allowBuiltins=false}={})=>{
  object(snapshot);const profile=object(snapshot.profile),config=object(snapshot.config);profileMetadata(profile);
  if(!engines.has(config.engine) || !allowBuiltins && !externalEngines.has(config.engine) || profile.builtin && externalEngines.has(config.engine) || profile.engine!=null && profile.engine!==config.engine)invalid();
  if(config.profile_id!==undefined && config.profile_id!==profile.id)invalid();
  if(typeof config.config!=='string' || !config.config.length || config.config.length>64*1024*1024)invalid();
  let parsed=cache.get(config.engine);if(!parsed){parsed=new Map();cache.set(config.engine,parsed);}
  if(!parsed.has(config.config)){secretText(config.config,64*1024*1024);parsed.set(config.config,parse(snapshot));}
  if(expectedType!==undefined && expectedType!==parsed.get(config.config))invalid();
 };
}
export function validateConfigurationProfiles(tables,{validateGateway=createConfigurationGatewayValidator()}={}){
 const configs=new Map(tables.profile_configs.map(row=>[row.profile_id,row]));
 for(const profile of tables.profiles){
  profileMetadata(profile);let config=configs.get(profile.id);
  const engine=profile.engine ?? config?.engine ?? (profile.builtin===1 && ['direct',...moduleEngines].includes(profile.protocol)?profile.protocol:null);
  if(engine===null){if(profile.builtin)invalid();continue;} // Historical addProfile drafts have no transport.
  if(!engines.has(engine))invalid();
  if(profile.engine==null)profile.engine=engine; // Same effective engine as the legacy COALESCE read.
  if(!config && profile.builtin===1 && moduleEngines.has(engine)){
   config={profile_id:profile.id,engine,config:engine==='tor'?JSON.stringify(normalizeTorSettings()):'{}'};
   tables.profile_configs.push(config);configs.set(profile.id,config);
  }
  if(!config){if(engine!=='direct')invalid();continue;}
  validateGateway({profile,config},undefined,{allowBuiltins:true});
 }
 return validateGateway;
}
function subscription(row,profiles,configs,owners,validateGateway){
 object(row.secrets);text(row.name,100);Object.assign(row,subscriptionSettings(row));row.secrets.url=resourceUrl(row.secrets.url);unique(row.members,'key');
 const profileIds=new Set();
 for(const member of row.members){text(member.key,256);identifier(member.profileId);optionalText(member.providerName,100);boolean(member.missing);const profile=profiles.get(member.profileId);if(!profile || profile.builtin || !configs.has(member.profileId) || profileIds.has(member.profileId) || owners.has(member.profileId))invalid();profileIds.add(member.profileId);owners.add(member.profileId);validateGateway({profile,config:configs.get(member.profileId)});}
 if(row.secrets.recordsComplete!==undefined)boolean(row.secrets.recordsComplete);
 if(row.secrets.records!==undefined){unique(row.secrets.records,'key');for(const record of row.secrets.records){text(record.key,256);text(record.label,100);text(record.type,100);validateGateway(record.snapshot,record.type);if(record.location!==undefined && record.location!==null){const location=object(record.location);if(location.countryCode===undefined || location.countryCode===null || location.countryCode==='')record.location=null;else if(typeof location.countryCode!=='string' || !/^[A-Z]{2}$/.test(location.countryCode))invalid();}}}
 timestamp(row.updatedAt);timestamp(row.nextAt);return row;
}
export function validateConfigurationRepositories(repositories,tables,{validateGateway=createConfigurationGatewayValidator()}={}){
 const result=object(repositories),profiles=new Map(tables.profiles.map(row=>[row.id,row])),configs=new Map(tables.profile_configs.map(row=>[row.profile_id,row])),owners=new Set();
 for(const table of CONFIGURATION_SECRET_TABLES){
  const rows=result[table];unique(rows,'id');if(rows.length>10000)invalid();
  for(const row of rows){identifier(row.id);optionalText(row.state,100);optionalText(row.stage,100);if(row.error!==undefined && row.error!==null && (typeof row.error!=='string' || row.error.length>8192))invalid();timestamp(row.createdAt);if(table==='access_points')point(row);if(table==='gateway_deployments')deployment(row,profiles);if(table==='gateway_subscriptions')subscription(row,profiles,configs,owners,validateGateway);}
 }
 return result;
}

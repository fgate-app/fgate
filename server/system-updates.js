import {verifiedRelease,verifyReleaseArchive,releaseAssetUrl,releasePlatform,releaseRepository} from './ready-release.js';
import {prepareUpdateRuntime,coordinatorArguments} from './update-runtime.js';
import {readSystemRelease,systemReleaseVersion,compareReleaseVersions} from './system-release.js';
import {readUpdateSource,writeUpdateSource} from './system-update-source.js';
import {createReadStream,readFileSync} from 'node:fs';
import {mkdir,writeFile,rename,rm,statfs} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {PublicError} from './public-error.js';
const exec=promisify(execFile);
const active=['checking','downloading','verifying','installing','restarting'];
export const systemRepository='fgate-app/fgate';
export function sourceCommit(value){if(typeof value!=='string'||! /^[a-f0-9]{40}$/.test(value))throw new PublicError('Invalid system update revision.');return value;}
export class SystemUpdates {
 constructor({state='/opt/freedomgate/module-updates',release='/opt/freedomgate/current',fetchImpl=fetch,execute=exec,gateways=()=>[],minimumFreeBytes=3*1024**3,supported=process.platform==='linux'&&['arm64','x64'].includes(process.arch)&&process.env.FREEDOMGATE_CONTAINER!=='1',prepareRuntime=prepareUpdateRuntime,verifyRelease=verifiedRelease,preferencesFile=join(state,'source-preferences.json')}={}){Object.assign(this,{state,release,fetchImpl,execute,supported,prepareRuntime,minimumFreeBytes,gateways,verifyRelease});this.preferencesFile=preferencesFile;this.task=null;}
 read(){try{return JSON.parse(readFileSync(join(this.state,'system.json'),'utf8'));}catch{return {};}}
 source(){return readUpdateSource(this.preferencesFile,this.read());}
 initializeSource(){writeUpdateSource(this.preferencesFile,this.source());}
 snapshot(){const row=this.read(),channel=this.source(),installed=readSystemRelease(this.release);if(row.candidate && (row.candidate.channel||'alpha')!==channel){row.candidate=null;row.state='idle';}if(row.state==='available' && row.candidate?.channel==='release' && compareReleaseVersions(row.candidate.version,installed?.version)===-1){row.candidate=null;row.state='current';}return {...row,channel,id:'system',supported:this.supported,current:systemReleaseVersion(installed)};}
 async recover(){if(this.task)return;if(!active.includes(this.read().state))return;try{await this.execute('systemctl',['is-active','--quiet','freedomgate-update.service']);return;}catch{}if(!active.includes(this.read().state))return;await this.set({state:'error',error:'System update was interrupted. Check the installed version before retrying.'});}
 get busy(){return !!this.task||active.includes(this.read().state);}
 async set(patch){await mkdir(this.state,{recursive:true,mode:0o755});const previous=this.read();if(patch.stage && patch.stage!==previous.stage && !patch.download)patch.download=null;const row={...previous,...patch};const next=join(this.state,'system-'+randomUUID()+'.next');await writeFile(next,JSON.stringify(row),{mode:0o644});await rename(next,join(this.state,'system.json'));}
 async check(){await this.set({state:'checking',error:null});try{
 this.initializeSource();const channel=this.source();let candidate;
 if(channel==='alpha'){
  const response=await this.fetchImpl(`https://api.github.com/repos/${systemRepository}/commits/main`,{headers:{'User-Agent':'FreedomGate','Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(30000),redirect:'error',maxBytes:2*1024*1024,validate:bytes=>sourceCommit(JSON.parse(bytes).sha)});
  if(!response.ok)throw Error();const commit=sourceCommit((await response.json()).sha);candidate={version:commit,commit,channel};
 }else{
  const latest=await this.fetchImpl(`https://api.github.com/repos/${releaseRepository}/releases/latest`,{headers:{'User-Agent':'FreedomGate','Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(30000),maxBytes:2*1024*1024,validate:bytes=>{const value=JSON.parse(bytes);if(!/^v\d+\.\d+\.\d+$/.test(value.tag_name) || value.prerelease || value.draft)throw Error('Invalid release response.');}});
  if(!latest.ok)throw Error();const release=await latest.json();if(release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name))throw Error();
  const version=release.tag_name.slice(1);
  const get=async name=>{const response=await this.fetchImpl(releaseAssetUrl(version,name),{signal:AbortSignal.timeout(30000),maxBytes:1024*1024,validate:bytes=>{if(name.endsWith('.json')){if(JSON.parse(bytes).schema!==1)throw Error('Invalid release inventory.');}else if(!/^[A-Za-z0-9+/]{86}==$/.test(bytes.toString('utf8').trim()))throw Error('Invalid release signature.');}});if(!response.ok)throw Error();return Buffer.from(await response.arrayBuffer());};
  const index=await get('release-index.json'),signature=(await get('release-index.sig')).toString('utf8').trim();
  const row=this.verifyRelease(index,signature);if(row.version!==version)throw Error();candidate={version:row.version,commit:row.commit,channel,index:index.toString('base64'),signature};
 }
 const installed=readSystemRelease(this.release),older=candidate.channel==='release' && compareReleaseVersions(candidate.version,installed?.version)===-1;
 await this.set({state:older || installed?.commit===candidate.commit && !installed.localChanges && installed.updatePhase!=='modules-pending'?'current':'available',candidate:older?null:candidate,checkedAt:Date.now()});
 }catch{await this.set({state:'error',error:'Could not check for system updates.'});}}

 start(op,version,channel){if(channel!==undefined && !['release','alpha'].includes(channel))throw new PublicError('Invalid update channel.');if(!['check','update'].includes(op))throw new PublicError('Unknown update operation.');if(!this.supported)throw Object.assign(new PublicError('System updates require a native Linux installation. Rebuild the Docker image externally.'),{status:400});if(this.busy)throw Object.assign(new PublicError('Wait for the current update to finish.'),{status:409});if(op==='update'&&(this.snapshot().state!=='available'||![this.read().candidate?.commit,this.read().candidate?.version].includes(version)))throw Object.assign(new PublicError('Check for system updates first.'),{status:409});if(channel!==undefined && op==='check')writeUpdateSource(this.preferencesFile,channel);this.task=(async()=>{if(channel!==undefined && op==='check')await this.set({channel,candidate:null});return op==='check'?this.check():this.update(this.read().candidate.commit);})().finally(()=>{this.task=null;});return {ok:true,accepted:true};}
 async update(commit){const work=join(this.state,'system-work-'+randomUUID());let transferWrites=Promise.resolve();try{await this.set({state:'downloading',work,backup:null,phase:null,coreVersion:null,error:null,download:null,progress:2,stage:'source',components:{},startedAt:Date.now(),stageStartedAt:Date.now(),action:null});await mkdir(work,{mode:0o700});const space=await statfs(work);if(space.bavail*space.bsize<this.minimumFreeBytes)throw new PublicError('At least 3 GiB of free space is required for a system update.');if(this.read().candidate?.channel==='release'){await this.prepareReadyUpdate(work,commit);return;}const response=await this.fetchImpl(`https://codeload.github.com/${systemRepository}/tar.gz/${sourceCommit(commit)}`,{signal:AbortSignal.timeout(600000),timeoutMs:600000,maxBytes:128*1024*1024,onProgress:download=>{transferWrites=transferWrites.then(()=>this.set({download}));}});await transferWrites;if(!response.ok)throw Error();const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>128*1024*1024)throw Error();await writeFile(join(work,'source.tar.gz'),bytes,{mode:0o600});await this.set({state:'verifying',progress:5,stage:'archive',stageStartedAt:Date.now()});await this.execute('python3',[new URL('../scripts/extract-system.py',import.meta.url).pathname,join(work,'source.tar.gz'),join(work,'source'),commit],{timeout:60000});await writeFile(join(work,'job.json'),JSON.stringify({commit,gateways:await this.gateways(),sha256:createHash('sha256').update(bytes).digest('hex')}),{mode:0o600});await this.set({state:'installing',work,stage:'updater',progress:6});const runtime=await this.prepareRuntime(work,{execute:this.execute,prepareNode:false});await this.execute('systemd-run',coordinatorArguments(runtime,work),{timeout:15000});}catch{await transferWrites.catch(()=>{});await this.set({state:'error',work:null,error:'Could not prepare the system update. The running version has been preserved.'});await rm(work,{recursive:true,force:true});}}
 async prepareReadyUpdate(work,commit){
  const candidate=this.read().candidate,row=this.verifyRelease(Buffer.from(candidate.index,'base64'),candidate.signature);
  if(row.commit!==commit || row.platform!==releasePlatform())throw Error('Release selection changed.');
  if(compareReleaseVersions(row.version,readSystemRelease(this.release)?.version)===-1)throw Error('A system release downgrade is not allowed.');
  let writes=Promise.resolve();
  const archive=join(work,'release.tar.gz');
  const validateFile=async file=>{const hash=createHash('sha256');let size=0;for await(const chunk of createReadStream(file)){size+=chunk.length;hash.update(chunk);}if(size!==row.asset.size || hash.digest('hex')!==row.asset.sha256)throw Error('Release archive checksum mismatch.');};
  const response=await this.fetchImpl(releaseAssetUrl(row.version,row.asset.name),{destination:archive,validateFile,signal:AbortSignal.timeout(600000),timeoutMs:600000,maxBytes:row.asset.size,onProgress:download=>{writes=writes.then(()=>this.set({download:{...download,totalBytes:row.asset.size}}));}});
  await writes;if(!response.ok)throw Error('Release download failed.');
  if(!response.downloadedFile){const bytes=Buffer.from(await response.arrayBuffer());verifyReleaseArchive(bytes,row.asset);await writeFile(archive,bytes,{mode:0o600});}else await validateFile(archive);
  await this.set({state:'verifying',stage:'archive',progress:5});
  await this.execute('python3',[new URL('../scripts/ready-release.py',import.meta.url).pathname,'extract','--archive',archive,'--root',join(work,'source'),'--platform',row.platform,'--commit',commit],{timeout:180000});
  await writeFile(join(work,'job.json'),JSON.stringify({commit,channel:'release',gateways:await this.gateways(),sha256:row.asset.sha256}),{mode:0o600});
  await this.set({state:'installing',stage:'updater',progress:6});
  const runtime=await this.prepareRuntime(work,{execute:this.execute,prepareNode:false});await this.execute('systemd-run',coordinatorArguments(runtime,work),{timeout:15000});
 }

}

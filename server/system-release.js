import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {replaceConfigurationFile} from './configuration-files.js';

export function readSystemRelease(release){
 try{
  const row=JSON.parse(readFileSync(join(release,'system-release.json'),'utf8'));
  return {...(/^\d+\.\d+\.\d+$/.test(row?.version)?{version:row.version}:{}),...(row?.updatePhase==='modules-pending'?{updatePhase:'modules-pending'}:{}),commit:typeof row?.commit==='string' && /^[a-f0-9]{40}$/.test(row.commit)?row.commit:null,localChanges:typeof row?.localChanges==='boolean'?row.localChanges:true,source:['git','archive','github-source','local'].includes(row?.source)?row.source:'local'};
 }catch{return null;}
}
export function systemReleaseVersion(row){return !row?'—':!row.commit?'local':(row.version||row.commit.slice(0,7))+(row.localChanges?'+local':'');}
export function recordInstalledRelease(release,expectedCommit){
 const row=readSystemRelease(release);
 if(!row?.commit || row.commit!==expectedCommit || row.updatePhase==='modules-pending')throw Error('The installed system revision does not match the requested update.');
 replaceConfigurationFile(join(release,'system-release.json'),Buffer.from(JSON.stringify({...row,installedAt:new Date().toISOString()})),{mode:0o644});
}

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
export function compareReleaseVersions(a,b){
 const parts=value=>typeof value==='string' && /^\d+\.\d+\.\d+$/.test(value)?value.split('.').map(part=>part.replace(/^0+(?=\d)/,'')):null;
 const left=parts(a),right=parts(b);if(!left || !right)return null;
 for(let i=0;i<3;i++){if(left[i].length!==right[i].length)return left[i].length>right[i].length?1:-1;if(left[i]!==right[i])return left[i]>right[i]?1:-1;}
 return 0;
}
export function recordInstalledRelease(release,expectedCommit){
 const row=readSystemRelease(release);
 if(!row?.commit || row.commit!==expectedCommit || row.updatePhase==='modules-pending')throw Error('The installed system revision does not match the requested update.');
 replaceConfigurationFile(join(release,'system-release.json'),Buffer.from(JSON.stringify({...row,installedAt:new Date().toISOString()})),{mode:0o644});
}

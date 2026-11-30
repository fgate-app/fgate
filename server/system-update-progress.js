const validModuleId=id=>typeof id==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(id) && !['constructor','prototype','__proto__'].includes(id);
export const systemUpdateStages=Object.freeze({source:2,archive:5,cache:6,torDownload:7,dependencies:8,runtime:12,reuse:16,tor:22,lantern:30,geph:36,outline:42,backup:48,web:57,frp:67,modules:75,package:83,activate:89,restart:94,health:98,complete:100});
export function installerProgress(line){const match=/^FG_UPDATE_STAGE ([a-z]+)$/.exec(line);return match&&Object.hasOwn(systemUpdateStages,match[1])?{stage:match[1],progress:systemUpdateStages[match[1]],stageStartedAt:Date.now(),action:null}:null;}

export function componentProgress(line){
 if(line.startsWith('FG_MODULE_INFO ')){
  let value;try{value=JSON.parse(line.slice(15));}catch{return null;}
  return value && validModuleId(value.id) && value.id!=='system' && ['name','version'].every(key=>typeof value[key]==='string' && value[key].length>0 && value[key].length<=100 && !/[\x00-\x1f\x7f]/.test(value[key]))?{id:value.id,name:value.name,version:value.version}:null;
 }
 if(line.startsWith('FG_DOWNLOAD_PROGRESS ')){
  let value;try{value=JSON.parse(line.slice(21));}catch{return null;}
  if(!value || typeof value!=='object' || Array.isArray(value))return null;
  if(!validModuleId(value.id) || !['downloading','waiting','complete','reuse','failed'].includes(value.state))return null;
  if(!Number.isSafeInteger(value.receivedBytes) || value.receivedBytes<0 || value.receivedBytes>128*1024*1024 || value.totalBytes!==null && (!Number.isSafeInteger(value.totalBytes) || value.totalBytes<0 || value.totalBytes>128*1024*1024) || !Number.isFinite(value.startedAt) || !Number.isFinite(value.lastProgressAt))return null;
  return {id:value.id,download:{receivedBytes:value.receivedBytes,totalBytes:value.totalBytes,startedAt:value.startedAt,lastProgressAt:value.lastProgressAt,state:value.state,...(['direct','gateway'].includes(value.downloadPath)?{downloadPath:value.downloadPath}:{})}};
 }

 const stage=/^FG_MODULE_STAGE ([a-z][a-z0-9-]{0,47}) (checking|downloading|building|extracting|verifying|packaging|reuse|complete) ([0-9]{1,3})$/.exec(line);
 if(stage&&validModuleId(stage[1])&&Number(stage[3])<=100)return {id:stage[1],stage:stage[2],progress:Number(stage[3])};
 const path=/^FG_MODULE_PATH ([a-z][a-z0-9-]{0,47}) (direct|gateway)$/.exec(line);
 return path&&validModuleId(path[1])?{id:path[1],downloadPath:path[2]}:null;
}

export function mergeComponentProgress(previous={},detail={},now=Date.now()){
 const terminal=stage=>['reuse','complete'].includes(stage);
 if(terminal(previous.stage) && !detail.stage && detail.download)return previous;
 const restarting=terminal(previous.stage) && detail.stage && !terminal(detail.stage);
 const value={...previous,...detail,startedAt:restarting || detail.stage && !previous.stage?now:previous.startedAt || (detail.download?now:undefined)};
 if(detail.progress!==undefined)value.progress=restarting?detail.progress:Math.max(previous.progress||0,detail.progress);
 if(previous.stage==='reuse' && detail.stage==='complete')value.stage='reuse';
 if(detail.stage && detail.stage!==previous.stage && !detail.download)value.download=null;
 if(terminal(value.stage)){value.download=null;value.downloadPath=null;value.finishedAt=previous.finishedAt||now;}
 else if(restarting)value.finishedAt=null;
 value.state=value.progress===100?'complete':'installing';return value;
}

// One normalization path for module events and both application install passes.
export function systemUpdatePatch(row,patch){
 const next={...patch};
 if(next.progress!==undefined && !next.phase){
  const scaled=row.phase==='core'?Math.round(8+next.progress*0.36):row.phase==='modules'?Math.round(45+next.progress*0.54):next.progress;
  next.progress=Math.max(row.progress||0,scaled);
 }
 if(next.stage && next.stage!==row.stage && !next.download)next.download=null;
 if(next.module){
  const {id,...detail}=next.module;
  next.components={...row.components,[id]:mergeComponentProgress(row.components?.[id],detail)};
  delete next.module;
 }
 return next;
}

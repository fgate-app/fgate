export const configurationFileLimit=90*1024*1024;
const active=()=>true;
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);

export function validateConfigurationPreview(value){
 if(!object(value) || !['gateways','rules','users'].every(key=>Number.isSafeInteger(value[key]) && value[key]>=0)
  || typeof value.network!=='boolean' || !Array.isArray(value.missingInterfaces)
  || value.missingInterfaces.some(name=>typeof name!=='string' || !name.trim())
  || value.cloudAccess!=null && (!object(value.cloudAccess) || typeof value.cloudAccess.reset!=='boolean'))throw Error('Invalid configuration preview.');
 return {...value,missingInterfaces:[...new Set(value.missingInterfaces)],...(value.cloudAccess?{cloudAccess:{...value.cloudAccess}}:{})};
}

async function importBody(source,isCurrent){
 if(!isCurrent())return null;
 if(source.backupId!=null){if(typeof source.backupId!=='string' || !source.backupId)throw Error('Backup not found.');return {backupId:source.backupId};}
 if(!source.file)throw Error('Choose a configuration file.');
 if(source.file.size>configurationFileLimit)throw Error('Configuration file is too large.');
 let text;try{text=await source.file.text();}catch{if(!isCurrent())return null;throw Error('Invalid configuration file.');}
 if(!isCurrent())return null;
 let parsed;try{parsed=JSON.parse(text);}catch{throw Error('Invalid configuration file.');}
 if(!object(parsed))throw Error('Invalid configuration file.');
 return {file:parsed,secret:source.secret};
}

async function post(api,path,body){
 if(typeof api!=='function')throw Error('Configuration restore is unavailable.');
 return api('configuration/'+path,{method:'POST',body:JSON.stringify(body)});
}

export async function previewConfiguration(api,source,{isCurrent=active}={}){
 const body=await importBody({...source},isCurrent);
 if(!body || !isCurrent())return null;
 const result=await post(api,'preview',body);
 return isCurrent()?validateConfigurationPreview(result):null;
}

export async function restoreConfiguration(api,source,preview,{restoreNetwork=true,isCurrent=active}={}){
 if(!isCurrent())return false;
 const summary=validateConfigurationPreview(preview);
 // Snapshot the request before reading a potentially slow file. A newer dialog
 // session must never supply its backup ID or network/cloud choices to this one.
 const snapshot={...source},path=snapshot.backupId!=null?'backups/'+encodeURIComponent(snapshot.backupId)+'/restore':'restore';
 const flags={confirm:true,restoreNetwork:restoreNetwork===true && summary.missingInterfaces.length===0,acknowledgeCloudReset:summary.cloudAccess?.reset===true};
 const body=await importBody(snapshot,isCurrent);
 if(!body || !isCurrent())return false;
 const result=await post(api,path,{...body,...flags});
 if(!isCurrent())return false;
 if(result?.ok!==true)throw Error('Invalid configuration restore response.');
 return true;
}

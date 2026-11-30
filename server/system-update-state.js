import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';

// Serialize read/modify/write, not just rename: download callbacks and phase
// transitions otherwise lose each other's fields or race on the temporary file.
export function createUpdateStateWriter(file,{work}={}){
 let queue=Promise.resolve();
 return change=>{
  const pending=queue.then(async()=>{
   await mkdir(dirname(file),{recursive:true,mode:0o755});
   let row;try{row=JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;row={};}
   if(work && row.work!==work)return row;
   const patch=typeof change==='function'?change(row):change;
   const next={...row,...patch},temporary=file+'.next-'+randomUUID();
   try{await writeFile(temporary,JSON.stringify(next),{mode:0o644,flag:'wx'});await rename(temporary,file);}finally{await rm(temporary,{force:true});}
   return next;
  });
  queue=pending.catch(()=>{});return pending;
 };
}

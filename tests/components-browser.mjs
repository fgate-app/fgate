import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const base=process.env.STORYBOOK_URL || 'http://127.0.0.1:6006';
let server,serverLog='';
async function available(){
 let response;
 try{response=await fetch(base+'/index.json',{signal:AbortSignal.timeout(3000)});}catch{return false;}
 if(!response.ok)throw Error('Expected Storybook at '+base+', got HTTP '+response.status);
 const index=await response.json();
 if(!index.entries?.['components-form-contracts--interactive'])throw Error('Storybook is missing the Form contracts story: '+base);
 return true;
}
try{
 if(!await available()){
  if(process.env.STORYBOOK_URL)throw Error('Configured Storybook is unavailable: '+base);
  server=spawn('npm',['run','storybook','--','--ci'],{cwd:root,detached:true,stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{serverLog=(serverLog+chunk).slice(-6000);});
  const ready=Date.now()+60000;
  while(!await available()){
   if(server.exitCode!==null || Date.now()>ready)throw Error('Storybook did not start:\n'+serverLog);
   await new Promise(resolve=>setTimeout(resolve,250));
  }
 }
 for(const name of ['meter-browser.mjs','dialog-scroll-browser.mjs','form-components-browser.mjs','select-browser.mjs','select-search-browser.mjs','mobile-popup-focus-browser.mjs','ios-popup-selection-browser.mjs']){
  console.log('\nRunning '+name);
  const child=spawn(process.execPath,['tests/'+name],{cwd:root,stdio:'inherit'});
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
  if(code!==0)throw Error(name+' failed (exit '+code+')');
 }
 console.log('\nForm component suite passed.');
}finally{if(server){try{process.kill(-server.pid,'SIGTERM');}catch{}}}

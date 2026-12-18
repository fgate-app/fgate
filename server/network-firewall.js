import {readFile,writeFile,unlink} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {nftablesSignature} from './nftables-integrity.js';
import {replaceConfigurationFile} from './configuration-files.js';

// The helper serializes network changes. Only a baseline captured after our
// own successful installation can establish that a live table is unchanged.
export class NetworkFirewall {
 constructor({run,file,table='freedomgate_nat'}){
  if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table))throw Error('Invalid firewall table.');
  Object.assign(this,{run,file,table});
 }
 async readSignature(){
  let text;
  try{text=await this.run('nft',['-j','-s','-t','list','table','inet',this.table],{env:{...process.env,LC_ALL:'C'}});}
  catch(error){if(/No such file or directory/.test(String(error.stderr || error.message)))return null;throw error;}
  return nftablesSignature(text,{table:this.table});
 }
 async ensure({rules,signature}){
  const live=await this.readSignature();
  let saved;try{saved=await readFile(this.file,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
  if(signature && live===signature && saved===rules)return {changed:false,signature};
  const staged=join(dirname(this.file),'network.refresh-'+randomUUID()+'.nft');
  try{
   await writeFile(staged,(live===null?'':`delete table inet ${this.table}\n`)+rules,{mode:0o600,flag:'wx'});
   await this.run('nft',['--check','-f',staged]);
   await this.run('nft',['-f',staged]);
   const installed=await this.readSignature();
   if(installed===null)throw Error('The client firewall was not installed.');
   replaceConfigurationFile(this.file,rules);
   return {changed:true,signature:installed};
  }finally{await unlink(staged).catch(error=>{if(error.code!=='ENOENT')throw error;});}
 }
}

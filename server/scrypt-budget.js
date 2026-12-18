import {scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {HttpError} from './http.js';
const derive=promisify(scrypt);
export class ScryptBudget {
 constructor({maxActive=2,maxPending=8,deriveKey=derive}={}){
  if(!Number.isInteger(maxActive)||maxActive<1||!Number.isInteger(maxPending)||maxPending<0)throw new RangeError('Invalid derivation budget.');
  Object.assign(this,{maxActive,maxPending,deriveKey});this.active=0;this.pending=[];
 }
 run(...args){
  if(this.active>=this.maxActive && this.pending.length>=this.maxPending)return Promise.reject(Object.assign(new HttpError(503,'Password processing is busy. Try again shortly.'),{code:'KDF_BUSY'}));
  return new Promise((resolve,reject)=>{
   const start=()=>{
    this.active++;
    const finish=()=>{this.active--;this.pending.shift()?.();};
    Promise.resolve().then(()=>this.deriveKey(...args)).then(value=>{finish();resolve(value);},error=>{finish();reject(error);});
   };
   if(this.active<this.maxActive)start();else this.pending.push(start);
  });
 }
 status(){return {active:this.active,pending:this.pending.length,maxActive:this.maxActive,maxPending:this.maxPending};}
}
export const scryptBudget=new ScryptBudget();
export const boundedScrypt=(...args)=>scryptBudget.run(...args);

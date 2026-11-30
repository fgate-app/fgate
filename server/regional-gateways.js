import {isRegionalGroup,regionalPolicy} from '../shared/geography.js';
import {resolveGatewayGroups} from './gateway-groups.js';
import {applyRoutesIfReady} from './route-runtime.js';
const membership=groups=>JSON.stringify((groups || []).filter(isRegionalGroup).map(g=>[g.id,regionalPolicy(g)]));
export class RegionalGateways {
 constructor(store,supervisor,{serialize=fn=>fn(),canRun=()=>true}={}){Object.assign(this,{store,supervisor,serialize,canRun});this.closed=false;this.task=null;}
 tick(){
  if(this.task || this.closed)return this.task || Promise.resolve();
  this.task=this.round().catch(()=>{}).finally(()=>{this.task=null;});return this.task;
 }
 async round(){
  if(!this.canRun() || this.supervisor?.status?.()?.state!=='running')return;
  if(membership(resolveGatewayGroups(this.store,this.supervisor))===membership(this.supervisor._routes?.connectionGroups))return;
  await this.serialize(async()=>{if(this.closed || !this.canRun())return;if(membership(resolveGatewayGroups(this.store,this.supervisor))!==membership(this.supervisor._routes?.connectionGroups))await applyRoutesIfReady(this.store,this.supervisor);});
 }

 async close(){this.closed=true;await this.task;}
}

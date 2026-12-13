import {normalizeRouteEntry} from './route-preset-entries.js';
import {isGlobalBlock} from './rule-devices.js';

// Compressed prefix tree: no cross-product of large preset lists and no regex
// execution. Result size and subtree exploration are bounded independently.
class PrefixIndex {
 constructor(){this.root={prefix:'',children:new Map(),values:[],first:Infinity};}
 add(key,value){let node=this.root,remaining=key;const path=[node];while(remaining){let child=node.children.get(remaining[0]);if(!child){child={prefix:remaining,children:new Map(),values:[],first:Infinity};node.children.set(remaining[0],child);node=child;path.push(node);break;}let length=0;while(length<Math.min(child.prefix.length,remaining.length)&&child.prefix[length]===remaining[length])length++;
  if(length<child.prefix.length){const branch={prefix:child.prefix.slice(0,length),children:new Map(),values:[],first:child.first};node.children.set(remaining[0],branch);child.prefix=child.prefix.slice(length);branch.children.set(child.prefix[0],child);child=branch;}
  remaining=remaining.slice(length);node=child;path.push(node);
 }node.values.push(value);for(const parent of path)parent.first=Math.min(parent.first,value.order);}
 matches(key,before,limit=64,accept=()=>true,descend=true){let node=this.root,remaining=key;const result=[];const take=n=>{for(const value of n.values){if(value.order>=before)break;if(!accept(value))continue;result.push(value);if(result.length>=limit){result.truncated=true;return false;}}return true;};
 while(true){if(node.first>=before)return result;if(!take(node))return result;if(!remaining)break;const child=node.children.get(remaining[0]);if(!child)return result;const prefix=child.prefix;if(remaining.startsWith(prefix)){remaining=remaining.slice(prefix.length);node=child;}else if(prefix.startsWith(remaining)){if(!descend)return result;node=child;remaining='';if(!take(node))return result;break;}else return result;}
 if(!descend)return result;const pending=[...node.children.values()];let visited=0;while(pending.length&&visited++<1024&&result.length<limit){const next=pending.pop();if(next.first>=before)continue;if(!take(next))break;pending.push(...next.children.values());}if(pending.length)result.truncated=true;return result;
 }
}
export function overlapAtom(raw){
 const value=normalizeRouteEntry(raw),cidr=value.split('/');let address=cidr[0],bits,binary;
 if(/^\d+\.\d+\.\d+\.\d+$/.test(address)){const bytes=address.split('.').map(Number);if(bytes.some(n=>n>255))return null;bits=32;binary=bytes.map(n=>n.toString(2).padStart(8,'0')).join('');}
 else if(address.includes(':')&&!/^(full|keyword|regexp):/.test(value)){
  try{address=new URL('http://['+address+']/').hostname.slice(1,-1);}catch{return null;}
  const parts=address.split('::'),left=parts[0]?parts[0].split(':'):[],right=parts[1]?parts[1].split(':'):[];const words=parts.length===2?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;if(words.length!==8)return null;bits=128;binary=words.map(word=>parseInt(word,16).toString(2).padStart(16,'0')).join('');
 }
 if(bits){const prefix=cidr[1]===undefined?bits:Number(cidr[1]);if(cidr.length>2||!Number.isInteger(prefix)||prefix<0||prefix>bits)return null;return {key:(bits===32?'4:':'6:')+binary.slice(0,prefix),kind:'ip',value};}
 if(value.startsWith('regexp:')||value.startsWith('keyword:'))return {key:'o:'+value,kind:'opaque',value};
 const full=value.startsWith('full:'),domain=full?value.slice(5):value;if(!/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/.test(domain))return null;
 return {key:'d:'+domain.split('.').reverse().join('.')+'.',kind:full?'full':'suffix',value};
}
function intersection(a,b){
 if(a.kind==='opaque'||b.kind==='opaque')return a.key===b.key?{atom:a,covers:true}:null;
 if(a.key.slice(0,2)!==b.key.slice(0,2))return null;
 if(a.key===b.key)return {atom:a.kind==='full'?a:b,covers:a.kind!=='full'||b.kind==='full'};
 if(b.key.startsWith(a.key)&&a.kind!=='full')return {atom:b,covers:true};
 if(a.key.startsWith(b.key)&&b.kind!=='full')return {atom:a,covers:false};return null;
}
function exclusionIndex(values){const index=new PrefixIndex();let unsupported=false;for(const value of values){const atom=overlapAtom(value);if(!atom||atom.kind==='opaque'){unsupported=true;continue;}index.add(atom.key,{atom,order:0});}return {index,unsupported,any:values.length>0};}
function compile(group,order){
 const manual=group.manualEntries ?? (group.presets?.length?[]:group.entries || []),exclusions=manual.filter(value=>normalizeRouteEntry(value).startsWith('exclude:')).map(value=>normalizeRouteEntry(value).slice(8));
 const sources=[{entries:manual.filter(value=>!normalizeRouteEntry(value).startsWith('exclude:')),exclusions},...(group.presets || []).map(p=>({entries:p.entries || [],exclusions:[...exclusions,...(p.exclusions || [])]}))];
 const records=[];let unsupported=0;
 for(const source of sources){const excluded=exclusionIndex(source.exclusions);for(const entry of source.entries){const atom=overlapAtom(entry);if(!atom||excluded.unsupported||atom.kind==='opaque'&&excluded.any){unsupported++;continue;}if(excluded.index.matches(atom.key,1).some(value=>intersection(value.atom,atom)?.covers))continue;records.push({atom,excluded,groupId:group.id,order,devices:group.devices || []});}}
 return {records,unsupported};
}
function scopesOverlap(a,b){return !a.length||!b.length||a.some(ip=>b.includes(ip));}
function scopeCovers(a,b){return !a.length||b.length>0&&b.every(ip=>a.includes(ip));}
function availableIntersection(source,target,atom){
 const contexts=[source.excluded,target.excluded];
 if(contexts.some(context=>context.unsupported || atom.kind==='opaque' && context.any))return null;
 if(!contexts.some(context=>context.any))return {restricted:false};
 if(atom.kind==='suffix'){
  const restricted=contexts.some(context=>{const hits=context.index.matches(atom.key,1,1,value=>!!intersection(value.atom,atom));return hits.length>0 || hits.truncated;});if(!restricted)return {restricted:false};
  const domain=atom.value;for(let i=0;i<16;i++){const host=i?'overlap-check-'+i+'.'+domain:domain;if(host.length>253)break;const witness=overlapAtom('full:'+host);if(witness && contexts.every(context=>!context.index.matches(witness.key,1,1,value=>!!intersection(value.atom,witness),false).length))return {restricted:true};}return null;
 }
 const matches=[];
 for(const context of contexts){const hits=context.index.matches(atom.key,1,64,value=>!!intersection(value.atom,atom),atom.kind!=='full');if(hits.truncated)return null;matches.push(...hits.map(hit=>hit.atom));}
 if(!matches.length)return {restricted:false};
 if(matches.some(excluded=>intersection(excluded,atom)?.covers))return null;
 if(atom.kind==='ip'){
  const range=value=>{const bits=value.key[0]==='4'?32:128,prefix=value.key.slice(2);return [BigInt('0b'+prefix.padEnd(bits,'0')),BigInt('0b'+prefix.padEnd(bits,'1'))];};
  const [start,end]=range(atom),ranges=matches.map(range).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);let cursor=start;
  for(const [left,right] of ranges){if(left>cursor)return {restricted:true};if(right>=cursor)cursor=right+1n;if(cursor>end)return null;}return {restricted:true};
 }
 return null;
}

export function analyzeRuleOverlaps(groups){
 const ordered=[...groups.filter(isGlobalBlock),...groups.filter(group=>!isGlobalBlock(group))].filter(group=>group.enabled!==false && !group.system);
 const compiled=ordered.map(compile),index=new PrefixIndex();for(const group of compiled)for(const record of group.records)index.add(record.atom.key,record);
 // Specific exceptions above a broader suffix/range are intentional first-match
 // routing. Warn only when an earlier entry covers a later entry, not merely
 // because the later catch-all also includes the earlier, narrower destination.
 const warnings=new Map();let limited=false;
 for(let i=0;i<compiled.length;i++){const current=compiled[i],owners=new Set(),examples=new Set();let covered=0,matched=0,moreRules=false;limited ||= current.unsupported>0;
  for(const record of current.records){let entire=false,hit=false;const candidates=index.matches(record.atom.key,i,64,()=>true,false);limited ||= !!candidates.truncated;for(const earlier of candidates){const common=intersection(earlier.atom,record.atom);if(!common?.covers||!scopesOverlap(earlier.devices,record.devices))continue;
    const available=availableIntersection(earlier,record,common.atom);if(!available)continue;hit=true;if(owners.size<5)owners.add(earlier.groupId);else if(!owners.has(earlier.groupId))moreRules=true;if(examples.size<3)examples.add(common.atom.value.slice(0,160));if(!available.restricted&&common.covers&&scopeCovers(earlier.devices,record.devices))entire=true;
   }if(hit)matched++;if(entire)covered++;
  }
  if(matched)warnings.set(ordered[i].id,{kind:!current.unsupported&&covered===current.records.length?'full':'partial',earlierIds:[...owners],examples:[...examples],moreRules});
 }
 return {warnings:Object.fromEntries(warnings),limited};
}

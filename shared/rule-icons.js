import catalog from './service-icon-map.json' with {type:'json'};
export const serviceIconRevision=catalog.revision;
export const serviceIconFormat=id=>Object.hasOwn(catalog.formats,id)?catalog.formats[id]:null;
export const serviceIconVersion=id=>id.startsWith('simple-icons--')?catalog.fallbackRevision:catalog.revision;
export const serviceIconRemoteUrl=id=>id.startsWith('simple-icons--')?`https://raw.githubusercontent.com/simple-icons/simple-icons/${catalog.fallbackRevision}/icons/${id.slice(14)}.svg`:`https://raw.githubusercontent.com/homarr-labs/dashboard-icons/${catalog.revision}/${serviceIconFormat(id)}/${id}.${serviceIconFormat(id)}`;
export const serviceIconUrl=id=>`/api/service-icons/${serviceIconVersion(id)}/${id}.${Object.hasOwn(catalog.formats,id)?catalog.formats[id]:'png'}`;
const own=(map,key)=>Object.hasOwn(map,key)?map[key]:undefined;
const normalize=value=>String(value || '').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu,'');
function domainIcon(entry){
 if(typeof entry!=='string' || entry.startsWith('exclude:'))return;
 const name=entry.trim().toLowerCase().replace(/^(?:full:|domain:)/,'').replace(/^\*\./,'').replace(/\.$/,'');
 if(!/^[a-z0-9.-]+$/.test(name) || /^[\d.]+$/.test(name))return;
 const labels=name.split('.');
 while(labels.length>1){const id=own(catalog.domains,labels.join('.'));if(id)return id;labels.shift();}
}
function presetIcon(id){return own(catalog.presets,id) || own(catalog.presets,String(id).replace(/^tracking--/,'').split('@')[0]);}
// Prefer explicit preset identity. Expanded lists can contain shared CDN domains;
// only inspect an unmapped preset, with a bounded scan, rather than relabelling it.
export function ruleIconServices(rule={}){
 const result=[],seen=new Set();
 const add=icon=>{const value=icon && !icon.startsWith('!')?icon:null,key=value || 'unknown';if(seen.has(key))return;seen.add(key);if(!value || result.filter(row=>row.icon).length<4)result.push({key,icon:value});};
 if(rule.system && catalog.presets.adguard)add(catalog.presets.adguard);
 const presets=Array.isArray(rule.presets)?rule.presets:(Array.isArray(rule.presetIds)?rule.presetIds:[]).map(id=>({id}));
 for(const preset of presets){
  const icon=presetIcon(preset.id);if(icon){add(icon);continue;}
  let found=false;
  for(const entry of (Array.isArray(preset.entries)?preset.entries:[]).slice(0,4096)){const id=domainIcon(entry);if(id){add(id);found=true;}}
  if(!found)add(null);

 }
 const manual=rule.manualEntries ?? rule.entries ?? [];
 for(const entry of (Array.isArray(manual)?manual:[]).slice(0,4096)){const id=domainIcon(entry);if(id)add(id);else if(typeof entry==='string' && entry.trim() && !entry.trim().startsWith('exclude:'))add(null);}
 if(!result.some(row=>row.icon) && !presets.length){const icon=own(catalog.names,normalize(rule.name));if(icon){result.length=0;seen.clear();add(icon);}}
 const missing=result.find(row=>!row.icon),known=result.filter(row=>row.icon);
 return missing?[...known.slice(0,3),missing]:known.slice(0,4);
}

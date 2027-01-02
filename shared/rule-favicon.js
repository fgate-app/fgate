// Only concrete public domain names are sent to the favicon service.
export function faviconDomain(entry){
 if(typeof entry!=='string')return null;
 const raw=entry.trim().replace(/^(?:full:|domain:)/i,'').replace(/^\*\./,'').replace(/\.$/,'');
 if(!raw || /^[\d.]+$/.test(raw) || /[\s/:\\?#@%\[\]]/.test(raw))return null;
 let domain;try{domain=new URL('https://'+raw).hostname.toLowerCase();}catch{return null;}
 if(domain.length>253 || !domain.includes('.') || /^[\d.]+$/.test(domain) || /(?:^|\.)(?:localhost|local|lan|home|internal|onion|invalid|test|example|arpa)$/.test(domain))return null;
 if(domain.split('.').some(label=>!/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(label)))return null;
 return domain;
}
export function firstRuleDomain(rule={}){
 const sources=Array.isArray(rule.entries) && rule.entries.length?[rule.entries]:[Array.isArray(rule.manualEntries)?rule.manualEntries:[],...(Array.isArray(rule.presets)?rule.presets:[]).map(preset=>Array.isArray(preset.entries)?preset.entries:[])];
 for(const entries of sources)for(const entry of entries){const domain=faviconDomain(entry);if(domain)return domain;}
 return null;
}
export const ruleFaviconUrl=domain=>'/api/rule-favicons/v1/'+encodeURIComponent(domain);

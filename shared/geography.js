import data from './geography.json' with {type:'json'};
import {countryCodes,resolveCountryCode} from './countries.js';
export const regionCountries=Object.fromEntries(Object.entries(data.regions).map(([id,row])=>[id,row.countries.filter(code=>countryCodes.has(code))]));
export const regionalPolicy=group=>JSON.stringify([group?.enabled,group?.resolvedMembers,group?.regionSettings,group?.fallbackAvailable]);
export const isRegionalGroup=group=>group?.kind==='region';
export function normalizeRegionSettings(value){
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(k=>!['locations','fallbackId'].includes(k)))throw Error('Invalid regional gateway settings.');
 if(!Array.isArray(value.locations) || !value.locations.length || value.locations.length>64 || value.locations.some(id=>typeof id!=='string' || !(id.startsWith('country:')?countryCodes.has(id.slice(8)):id.startsWith('region:') && Object.hasOwn(regionCountries,id.slice(7)))))throw Error('Select valid countries or regions.');
 if(value.fallbackId!=null && (typeof value.fallbackId!=='string' || !/^[\w-]{1,100}$/.test(value.fallbackId)))throw Error('Invalid reserve gateway.');
 return {locations:[...new Set(value.locations)],fallbackId:value.fallbackId || null};
}
export function regionalMembers(profiles,settings,locations){
 const allowed=new Set(settings.locations.flatMap(id=>id.startsWith('country:')?[id.slice(8)]:regionCountries[id.slice(7)] || []));
 return profiles.filter(p=>p.enabled!==false && !['direct','zapret'].includes(p.engine) && !p.automaticOnly && !p.diagnosticOnly && locations.get(p.id)?.status==='ok' && allowed.has(resolveCountryCode(locations.get(p.id)))).map(p=>p.id);
}
const aliases={'country:US':['USA','США'],'country:GB':['UK','Britain'],'region:european-union':['EU','ЕС','Евросоюз','欧盟']};
export function regionLabel(code,locale='en'){const row=Object.values(data.regions).find(row=>row.code===code);return row?.names?.[locale] || row?.names?.[locale.split('-')[0]==='zh'?'zh-CN':locale.split('-')[0]] || row?.names?.en;}
const optionsCache=new Map();
export function geographyOptions(locale='en'){
 if(optionsCache.has(locale))return optionsCache.get(locale);
 const display=new Intl.DisplayNames([locale,'en'],{type:'region'}),names=['en','ru','zh-CN'].map(lang=>{const display=new Intl.DisplayNames([lang],{type:'region'});return {of:code=>regionLabel(code,lang) || display.of(code)};});
 const label=code=>regionLabel(code,locale) || display.of(code);
 const rows=[...Object.entries(data.regions).map(([id,row])=>({value:'region:'+id,code:row.code,kind:'region'})),...[...countryCodes].map(code=>({value:'country:'+code,code,kind:'country'}))].map(row=>({...row,label:label(row.code),searchAliases:[row.code,label(row.code),...(aliases[row.value] || []),...names.map(n=>n.of(row.code))],searchText:[label(row.code),row.code,row.value,...(aliases[row.value] || []),...names.map(n=>n.of(row.code))].join(' ')}));
 optionsCache.set(locale,rows);return rows;
}

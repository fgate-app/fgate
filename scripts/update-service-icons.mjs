import {getIconSlug} from 'simple-icons/sdk';
import {readFileSync,writeFileSync} from 'node:fs';
const repository='homarr-labs/dashboard-icons',revision=process.argv[2],fallbackRevision=process.argv[3];
if(!/^[a-f0-9]{40}$/.test(revision || ''))throw Error('Pass an explicit Dashboard Icons commit SHA.');
if(!/^[a-f0-9]{40}$/.test(fallbackRevision || ''))throw Error('Pass an explicit Simple Icons commit SHA as the second argument.');
const get=async url=>{const response=await fetch(url,{headers:{'User-Agent':'FreedomGate-icon-catalog'},signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Catalog request failed: '+response.status);return response.json();};
const [tree,metadata]=await Promise.all([get(`https://api.github.com/repos/${repository}/git/trees/${revision}?recursive=1`),get(`https://raw.githubusercontent.com/${repository}/${revision}/metadata.json`)]);
if(tree.truncated)throw Error('Incomplete source tree.');
const icons={};
for(const format of ['svg','png','webp'])for(const row of tree.tree){
 const match=new RegExp('^'+format+'/([a-z0-9][a-z0-9-]*)\\.'+format+'$').exec(row.path);
 if(row.type==='blob' && match && !Object.hasOwn(icons,match[1]) && row.size>0 && row.size<=1024*1024)icons[match[1]]={format,sha:row.sha,size:row.size};
}
const normalized=value=>String(value).toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu,'');
const candidates=new Map(),add=(name,id)=>{const key=normalized(name);if(!key)return;if(!candidates.has(key))candidates.set(key,new Set());candidates.get(key).add(id);};
for(const [id,record] of Object.entries(metadata))if(icons[id])for(const name of [id,...record.aliases || []])add(name,id);
const names=Object.fromEntries([...candidates].filter(([,ids])=>ids.size===1).map(([key,ids])=>[key,[...ids][0]]));
const [simpleTree,simpleData]=await Promise.all([get(`https://api.github.com/repos/simple-icons/simple-icons/git/trees/${fallbackRevision}?recursive=1`),get(`https://raw.githubusercontent.com/simple-icons/simple-icons/${fallbackRevision}/data/simple-icons.json`)]);
if(simpleTree.truncated)throw Error('Incomplete fallback source tree.');
const simpleFiles=new Map(simpleTree.tree.filter(row=>row.type==='blob' && /^icons\/[a-z0-9][a-z0-9-]*\.svg$/.test(row.path) && row.size>0 && row.size<=1024*1024).map(row=>[row.path,row]));
const fallbackCandidates=new Map();
for(const row of simpleData){
 const slug=getIconSlug(row),file=simpleFiles.get('icons/'+slug+'.svg');if(!file || Object.hasOwn(icons,slug))continue;
 const id='simple-icons--'+slug;icons[id]={format:'svg',repository:'simple-icons/simple-icons',revision:fallbackRevision,path:file.path,sha:file.sha,size:file.size};
 for(const name of [slug,row.title,...row.aliases?.aka || [],...Object.values(row.aliases?.loc || {})]){const key=normalized(name);if(!fallbackCandidates.has(key))fallbackCandidates.set(key,new Set());fallbackCandidates.get(key).add(id);}
}
for(const [key,ids] of fallbackCandidates)if(!Object.hasOwn(names,key) && ids.size===1)names[key]=[...ids][0];
const domains={},overrides={};
const seeds=JSON.parse(readFileSync(new URL('./service-icon-seeds.json',import.meta.url)));
const missingSeeds=[];
for(const row of seeds){const id=row.icons.find(id=>icons[id]) || row.icons.map(id=>'simple-icons--'+id).find(id=>Object.hasOwn(icons,id)) || row.icons.map(id=>names[normalized(id)]).find(Boolean) || '!'+row.icons[0];if(id.startsWith('!'))missingSeeds.push(row.icons[0]);for(const name of [...row.icons,...row.names || []])names[normalized(name)]=id;for(const domain of row.domains || [])domains[domain]=id;for(const preset of [...row.icons,...row.presets || []])overrides[preset]=id;}
const catalog=JSON.parse(readFileSync(new URL('../packaging/domain-list-catalog.json',import.meta.url)));
const presets={...overrides};
for(const row of catalog.presets){const base=row.id.replace(/^tracking--/,'').split('@')[0];if(base.startsWith('category-') || row.id==='tracking--all')continue;const id=overrides[base] || (icons[base]?base:names[normalized(base)]);if(id)presets[row.id]=id;}
const sorted=rows=>Object.fromEntries(Object.entries(rows).sort(([a],[b])=>a.localeCompare(b,'en')));
writeFileSync(new URL('../packaging/service-icons.json',import.meta.url),JSON.stringify({repository,revision,fallbackRevision,icons:sorted(icons)},null,2)+'\n');
writeFileSync(new URL('../shared/service-icon-map.json',import.meta.url),JSON.stringify({revision,fallbackRevision,formats:sorted(Object.fromEntries(Object.entries(icons).map(([id,row])=>[id,row.format]))),presets:sorted(presets),domains:sorted(domains),names:sorted(names)},null,2)+'\n');
console.log(JSON.stringify({repository,revision,icons:Object.keys(icons).length,presetMappings:Object.keys(presets).length,domains:Object.keys(domains).length,missingSeeds}));

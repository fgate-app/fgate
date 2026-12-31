#!/usr/bin/env node
// wiki/ is the source of truth; native GitHub Wiki uses a separate repository.
import {readFile,readdir,lstat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,relative,posix,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const repository='https://github.com/fgate-app/fgate';
const wikiBase=repository+'/wiki/';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function wikiPageName(file){
 const ru=file.endsWith('.ru.md'),slug=file.replace(/(?:\.ru)?\.md$/,'');
 const special={README:'Home',api:'API','vps-vpn':'VPS-VPN','router-mikrotik':'Router-MikroTik','router-keenetic':'Router-Keenetic'};
 return (special[slug] || slug.split('-').map(part=>part[0].toUpperCase()+part.slice(1)).join('-'))+(ru?'-RU':'');
}
export async function wikiPages(source=resolve(root,'wiki')){
 const files=(await readdir(source)).filter(file=>/^[a-zA-Z][a-zA-Z0-9.-]*\.md$/.test(file)).sort();
 const names=new Map(files.map(file=>[file,wikiPageName(file)])),pages=new Map();
 for(const file of files){
  if(!(await lstat(resolve(source,file))).isFile())throw Error('Wiki source must be a regular file.');
  const text=await readFile(resolve(source,file),'utf8');
  const rewritten=text.replace(/(!?\[[^\]\n]*\]\()([^\s)]+)(\))/g,(whole,before,target,after)=>{
   if(/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target))return whole;
   const [path,anchor]=target.split('#',2),local=posix.normalize(posix.join('wiki',decodeURIComponent(path)));
   if(local.startsWith('wiki/') && names.has(local.slice(5)))return before+wikiBase+names.get(local.slice(5))+(anchor?'#'+anchor:'')+after;
   if(local.startsWith('../') || local.startsWith('/') || path.startsWith('//'))throw Error('Wiki link escapes the repository.');
   return before+(before.startsWith('!')?'https://raw.githubusercontent.com/fgate-app/fgate/main/':repository+'/blob/main/')+local+(anchor?'#'+anchor:'')+after;
  });
  const output=names.get(file)+'.md';if(pages.has(output))throw Error('Duplicate wiki page name.');pages.set(output,rewritten);
 }
 const navigation=resolve(source,'navigation.json');
 if(!(await lstat(navigation)).isFile())throw Error('Wiki navigation must be a regular file.');
 const groups=JSON.parse(await readFile(navigation,'utf8')),seen=new Set();
 if(!Array.isArray(groups) || !groups.length)throw Error('Wiki navigation must contain groups.');
 const sidebar=groups.map(group=>{
  if(!group || !['en','ru'].every(lang=>typeof group[lang]==='string' && group[lang].trim() && !/[\r\n]/.test(group[lang])) || !Array.isArray(group.pages) || !group.pages.length)throw Error('Invalid wiki navigation group.');
  const links=group.pages.map(slug=>{
   if(typeof slug!=='string' || !/^[a-z][a-z0-9-]*$/.test(slug) || seen.has(slug))throw Error('Invalid or duplicate wiki navigation page.');
   seen.add(slug);
   const pair=['.md','.ru.md'].map(suffix=>{
    const name=names.get(slug+suffix),text=pages.get(name+'.md');
    if(!name || !text)throw Error('Wiki navigation page is missing a language.');
    return '['+fileTitle(text)+']('+wikiBase+name+')';
   });
   return '- '+pair.join(' · ');
  });
  return '### '+group.en+' / '+group.ru+'\n\n'+links.join('\n');
 }).join('\n\n');
 pages.set('_Sidebar.md','# FreedomGate\n\n[English]('+wikiBase+'Home) · [Русский]('+wikiBase+'Home-RU)\n\n'+sidebar+'\n');
 pages.set('_Footer.md','[FreedomGate]('+repository+') · [English]('+wikiBase+'Home) · [Русский]('+wikiBase+'Home-RU) · [Documentation sources]('+repository+'/tree/main/wiki)\n');
 return pages;
}
function fileTitle(text){return text.split('\n')[0].replace(/^#\s*/, '');}
export async function exportWiki(destination,{source}={}){
 const output=resolve(destination);await mkdir(output,{recursive:true});
 // Never overwrite an existing wiki checkout or unrelated files.
 if((await readdir(output)).length)throw Error('Choose an empty output directory.');
 const pages=await wikiPages(source);for(const [file,text] of pages)await writeFile(resolve(output,file),text,{flag:'wx'});
 return pages.size;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==3){console.error('Usage: node scripts/export-wiki.mjs EMPTY_OUTPUT_DIRECTORY');process.exitCode=1;}
 else try{const destination=resolve(process.argv[2]),path=relative(root,destination);if(path!=='..' && !path.startsWith('..'+sep))throw Error('Export outside the source repository.');console.log(`Exported ${await exportWiki(destination)} pages to ${destination}`);}catch(error){console.error(error.message);process.exitCode=1;}
}

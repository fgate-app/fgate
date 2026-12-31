import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,mkdtemp,writeFile,rm,symlink,mkdir} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {wikiPages,exportWiki} from '../scripts/export-wiki.mjs';
import {mihomoTypes} from '../shared/mihomo-proxy.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=join(root,'wiki');
const links=text=>[...text.matchAll(/!?\[[^\]\n]*\]\(([^\s)]+)\)/g)].map(match=>match[1]);
function anchors(text){return new Set([...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map(match=>match[1].toLowerCase().replace(/[`*_]/g,'').replace(/[^\p{L}\p{N}_ -]/gu,'').replace(/ /g,'-')));}
test('wiki guides are bilingual and all repository links and section anchors resolve',async()=>{
 const files=(await readdir(source)).filter(file=>file.endsWith('.md'));
 for(const file of files){
  assert.ok(files.includes(file.endsWith('.ru.md')?file.replace('.ru.md','.md'):file.replace('.md','.ru.md')),file+' language pair');
  const text=await readFile(join(source,file),'utf8');
  for(const link of links(text)){
   if(/^[a-z][a-z0-9+.-]*:/i.test(link))continue;
   const [path,anchor]=link.split('#'),target=resolve(source,path || file);assert.ok(target.startsWith(root+'/'),file+' '+link);
   const content=await readFile(target,'utf8');if(anchor)assert.ok(anchors(content).has(decodeURIComponent(anchor)),file+' anchor '+link);
  }
 }
 for(const slug of ['overview','network-architecture','gateways','rules','clients','access-points','connections','settings','api','requirements','vps-vpn','router-mikrotik','router-keenetic','installation','initial-setup'])for(const suffix of ['','.ru'])assert.match(await readFile(join(source,slug+suffix+'.md'),'utf8'),/^## (FAQ|Вопросы и ответы)$/m);
});
test('native wiki export rewrites every local page link and repository asset without broken targets',async()=>{
 const pages=await wikiPages();assert.ok(pages.has('Home.md'));assert.ok(pages.has('Home-RU.md'));assert.ok(pages.has('_Sidebar.md'));
 for(const [file,text] of pages)for(const link of links(text)){
  const native=/^https:\/\/github.com\/fgate-app\/fgate\/wiki\/(.+)$/.exec(link);
  if(!native && /^[a-z][a-z0-9+.-]*:/i.test(link))continue;
  const [path,anchor]=(native?native[1]:link).split('#'),target=path?path+'.md':file;assert.ok(pages.has(target),file+' '+link);
  if(anchor)assert.ok(anchors(pages.get(target)).has(decodeURIComponent(anchor)),file+' '+link);
 }
 assert.match(pages.get('API.md'),/https:\/\/github.com\/fgate-app\/fgate\/blob\/main\/server\/public-api.openapi.json/);
 for(const name of ['README.md','README.ru.md'])for(const link of links(await readFile(join(root,name),'utf8'))){
  const match=/^https:\/\/github.com\/fgate-app\/fgate\/wiki\/([^#]+)(?:#(.*))?$/.exec(link);if(match)assert.ok(pages.has(match[1]+'.md'),name+' '+link);
 }
});
test('API guide endpoint lists match the contract and Bash examples send valid JSON without network access',async()=>{
 const spec=JSON.parse(await readFile(join(root,'server/public-api.openapi.json'),'utf8'));
 const expected=Object.entries(spec.paths).flatMap(([path,methods])=>Object.keys(methods).map(method=>method.toUpperCase()+' '+path)).sort();
 for(const file of ['api.md','api.ru.md']){
  const text=await readFile(join(source,file),'utf8'),actual=[...text.matchAll(/^\| `([A-Z]+ \/[^`]+)` \|/gm)].map(match=>match[1]).sort();assert.deepEqual(actual,expected,file);
  for(const [,block] of text.matchAll(/```bash\n([\s\S]*?)```/g)){
   const syntax=spawnSync('bash',['-n'],{input:block,encoding:'utf8'});assert.equal(syntax.status,0,syntax.stderr);
   const script='curl(){ printf "%s\\0" "$@"; }; FG_BASE=http://example.test; FG_API_TOKEN=synthetic;\n'+block;
   const run=spawnSync('bash',['-c',script],{input:'synthetic-token\n',encoding:'utf8'});assert.equal(run.status,0,run.stderr);
   const args=run.stdout.split('\0'),index=args.indexOf('--data');if(index>=0)assert.deepEqual(JSON.parse(args[index+1]),{routeId:'REPLACE_WITH_GROUP_ID'});
  }
 }
});
test('export refuses existing output content and non-regular sources without overwriting data',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fg-wiki-export-'));
 try{
  await writeFile(join(dir,'keep.md'),'unrelated page');await assert.rejects(exportWiki(dir),/empty output/);assert.equal(await readFile(join(dir,'keep.md'),'utf8'),'unrelated page');
  const malicious=join(dir,'source');await mkdir(malicious);await symlink(join(dir,'keep.md'),join(malicious,'Page.md'));await assert.rejects(wikiPages(malicious),/regular file/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('each language index reaches every guide, and every supported protocol has its own catalogue entry',async()=>{
 const files=(await readdir(source)).filter(file=>file.endsWith('.md'));
 for(const ru of [false,true]){
  const suffix=ru?'.ru.md':'.md',expected=files.filter(file=>file.endsWith('.ru.md')===ru),seen=new Set(),queue=['README'+suffix];
  for(let i=0;i<queue.length;i++){
   const file=queue[i];if(seen.has(file))continue;seen.add(file);
   for(const link of links(await readFile(join(source,file),'utf8'))){
    if(/^[a-z][a-z0-9+.-]*:/i.test(link))continue;
    const target=link.split('#')[0];if(expected.includes(target) && !seen.has(target))queue.push(target);
   }
  }
  assert.deepEqual([...seen].sort(),expected.sort(),ru?'Russian guide reachability':'English guide reachability');
  const catalogue=await readFile(join(source,'protocols'+suffix),'utf8');
  for(const type of mihomoTypes){
   const slug=({ss:'shadowsocks',ssr:'shadowsocksr',naive:'naiveproxy'})[type] || type,file='protocol-'+slug+suffix;
   assert.ok(files.includes(file),'Missing protocol guide: '+type);assert.ok(links(catalogue).includes(file),'Missing catalogue entry: '+type);
   const text=await readFile(join(source,file),'utf8');assert.ok(text.length>500,'Guide lacks usable instructions: '+file);
  }
 }
});

test('section guides teach their main task before shared bulk interactions, while legacy anchors remain',async()=>{
 for(const suffix of ['.md','.ru.md']){
  for(const slug of ['gateways','rules','clients']){
   const text=await readFile(join(source,slug+suffix),'utf8'),headings=[...text.matchAll(/^## (.+)$/gm)].map(match=>match[1]);
   assert.ok(!/Bulk|Массов|Unpin|закрепление/u.test(headings[0]),slug+suffix+' must start with its main scenario');
   assert.ok(links(text).includes('working-with-tables'+suffix));
  }
  const gateways=await readFile(join(source,'gateways'+suffix),'utf8');
  for(const heading of ['XHTTP','NaiveProxy',suffix==='.md'?'Snell and Sudoku':'Snell и Sudoku'])assert.ok(anchors(gateways).has(heading.toLowerCase().replace(/ /g,'-')));
 }
 const pages=await wikiPages(),sidebar=pages.get('_Sidebar.md');
 assert.match(sidebar,/### Get started \/ Начало работы/);assert.match(sidebar,/### Connection reference \/ Способы подключения/);
 assert.ok(!sidebar.includes('/wiki/Protocol-Vless)'),'Protocol leaves belong in the catalogue, not a flat sidebar');
});

test('wiki navigation rejects missing translations, duplicate pages and symlinks',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'fg-wiki-navigation-'));
 try{
  await writeFile(join(folder,'one.md'),'# One\n');
  const navigation=join(folder,'navigation.json'),write=groups=>writeFile(navigation,JSON.stringify(groups));
  await write([{en:'Start',ru:'Начало',pages:['one']}]);await assert.rejects(wikiPages(folder),/missing a language/);
  await writeFile(join(folder,'one.ru.md'),'# Один\n');
  await write([{en:'Start',ru:'Начало',pages:['one','one']}]);await assert.rejects(wikiPages(folder),/duplicate/);
  await write([{en:'Start',ru:'Начало',pages:['../one']}]);await assert.rejects(wikiPages(folder),/Invalid/);
  await rm(navigation);await writeFile(join(folder,'config.json'),'[]');await symlink(join(folder,'config.json'),navigation);await assert.rejects(wikiPages(folder),/regular file/);
 }finally{await rm(folder,{recursive:true,force:true});}
});

test('documented import examples parse through the real gateway importer in both languages',async()=>{
 const {configRecords}=await import('../shared/gateway-config.js');
 const {Store}=await import('../server/store.js');
 for(const suffix of ['.md','.ru.md']){
  const text=await readFile(join(source,'import-configurations'+suffix),'utf8');
  const examples=[...text.matchAll(/```json\n([\s\S]*?)```/g)];assert.ok(examples.length,'Missing import example');
  const store=new Store(':memory:');
  try{
   for(const [,example] of examples){
    const records=configRecords(example);assert.equal(records.length,1);
    const profile=store.importProfile({value:records[0]});assert.equal(profile.protocol,'socks5');
    const snapshot=store.profileSnapshot(profile.id);assert.equal(JSON.parse(snapshot.config.config).mihomo.server,'192.0.2.10');
   }
  }finally{store.close();}
 }
});

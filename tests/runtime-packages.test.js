import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdtempSync,mkdirSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isBuiltin} from 'node:module';
import {spawnSync} from 'node:child_process';
import {vgc} from './fixtures/vgc.mjs';
const runtime=JSON.parse(readFileSync('packaging/runtime-packages.json'));
function walk(folder,visit){for(const entry of readdirSync(folder,{withFileTypes:true})){if(['bin','vendor','node_modules'].includes(entry.name))continue;const path=join(folder,entry.name);if(entry.isDirectory())walk(path,visit);else visit(path);}}
function checker(folder){return spawnSync(process.execPath,['scripts/check-runtime-dependencies.mjs'],{cwd:folder,encoding:'utf8'});}
function fixture(run){
 const folder=mkdtempSync(join(tmpdir(),'fg-runtime-package-'));
 try{
  for(const name of ['shared','server','packaging','scripts','web/src','web/public','web/dist'])mkdirSync(join(folder,'source',name),{recursive:true});
  const source=join(folder,'source');
  for(const name of ['package.json','package-lock.json','README.md','LICENSE','Dockerfile','compose.yaml','.dockerignore','install.sh'])cpSync(name,join(source,name));
  for(const dir of ['shared','server','packaging'])walk(dir,path=>{if(!/\.(js|json)$/.test(path))return;mkdirSync(join(source,path,'..'),{recursive:true});cpSync(path,join(source,path));});
  for(const name of JSON.parse(readFileSync('packaging/release-scripts.json')))cpSync(join('scripts',name),join(source,'scripts',name));
  for(const name of ['index.html','vite.config.js'])writeFileSync(join(source,'web',name),'fixture');
  writeFileSync(join(source,'web/dist/index.html'),'<html>fixture</html>');
  for(const name of Object.keys(runtime))cpSync(join('node_modules',name),join(source,'node_modules',name),{recursive:true});
  run({folder,source});
 }finally{rmSync(folder,{recursive:true,force:true});}
}
test('runtime manifest covers external server/shared imports and Docker copies every declared package',()=>{
 const imported=new Set();for(const dir of ['server','shared'])walk(dir,path=>{
  if(!path.endsWith('.js'))return;const text=readFileSync(path,'utf8');
  for(const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)){
   const name=match[1];if(!name.startsWith('.') && !name.startsWith('/') && !isBuiltin(name))imported.add(name.startsWith('@')?name.split('/').slice(0,2).join('/'):name.split('/')[0]);
  }
 });
 assert.deepEqual([...imported].sort(),Object.keys(runtime).sort());
 const docker=readFileSync('Dockerfile','utf8');for(const name of imported)assert.ok(docker.includes(`COPY --from=web-build /build/node_modules/${name} ./node_modules/${name}`));
 assert.ok(docker.includes('RUN /opt/freedomgate/runtime/node/bin/node scripts/check-runtime-dependencies.mjs'));
 const installer=readFileSync('scripts/install.sh','utf8'),check=installer.indexOf('node scripts/check-runtime-dependencies.mjs\n');
 assert.ok(check>0 && check<installer.indexOf('activation_started=1'));
 assert.ok(installer.includes('! node scripts/check-runtime-dependencies.mjs --quiet'));
});
test('assembled isolated release loads the actual server and imports VGC without parent node_modules',()=>fixture(({folder,source})=>{
 const target=join(folder,'release'),pack=spawnSync('python3',['scripts/package-tree.py','--source',source,'--target',target],{encoding:'utf8'});assert.equal(pack.status,0,pack.stderr);
 const checked=checker(target);assert.equal(checked.status,0,checked.stderr);
 const result=spawnSync(process.execPath,['--input-type=module','-e',"import {readFileSync} from 'node:fs';const {configRecords}=await import('./shared/gateway-config.js');if(configRecords(readFileSync(0,'utf8')).length!==3)throw Error('VGC fixture failed');await import('./server/index.js');"],{cwd:target,input:vgc(),encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 const manifest=JSON.parse(readFileSync(join(target,'release-manifest.json')));assert.ok(JSON.stringify(manifest).includes('node_modules/fflate/esm/index.mjs'));
}));
test('runtime preflight rejects missing packages, broken entry points, parent fallback and wrong versions',()=>fixture(({folder,source})=>{
 assert.equal(checker(source).status,0);
 const manifest=join(source,'node_modules/fflate/package.json'),original=readFileSync(manifest,'utf8');writeFileSync(manifest,original.replace('"version": "0.8.4"','"version": "0.0.0"'));
 assert.notEqual(checker(source).status,0);writeFileSync(manifest,original);
 const entry=join(source,'node_modules/fflate/esm/index.mjs');writeFileSync(entry,'not valid JavaScript @');assert.notEqual(checker(source).status,0);
 rmSync(entry);assert.notEqual(checker(source).status,0);
 rmSync(join(source,'node_modules/fflate'),{recursive:true});
 cpSync('node_modules/fflate',join(folder,'node_modules/fflate'),{recursive:true});
 const parent=spawnSync(process.execPath,['--input-type=module','-e',"await import('fflate')"],{cwd:source,encoding:'utf8'});assert.equal(parent.status,0,parent.stderr);
 const failure=checker(source);assert.notEqual(failure.status,0);assert.match(failure.stderr,/fflate/);assert.doesNotMatch(failure.stderr,/ERR_MODULE_NOT_FOUND|at file:/);
}));
test('installer refreshes stale source dependencies and rejects an incomplete ready kit before activation',()=>fixture(({folder,source})=>{
 const script=readFileSync('scripts/install.sh','utf8'),start=script.indexOf('if [ "$ready" = 1 ];then test -f web/dist/index.html'),end=script.indexOf('if [ ! -f web/dist/index.html ];then npm run build;fi',start);
 assert.ok(start>0 && end>start);const block=script.slice(start,end);
 const log=join(folder,'npm-calls'),marker=join(folder,'activated');
 const prefix='set -e\nnpm(){ printf "%s\\n" "$*" >> "$CALLS"; cp -R "$FF_FIXTURE_SOURCE" node_modules/fflate; }\n';
 const env={...process.env,ROOT:source,FREEDOMGATE_BUILD_PROXY:'',npm_config_registry:'fixture',FF_FIXTURE_SOURCE:join(process.cwd(),'node_modules/fflate'),CALLS:log,MARKER:marker};
 rmSync(join(source,'node_modules/fflate'),{recursive:true});
 const repaired=spawnSync('sh',['-c',prefix+'ready=0\n'+block+'printf ready > "$MARKER"\n'],{cwd:source,env,encoding:'utf8'});
 assert.equal(repaired.status,0,repaired.stderr);assert.match(readFileSync(log,'utf8'),/^ci --ignore-scripts --no-audit --fund=false\n$/);assert.equal(readFileSync(marker,'utf8'),'ready');
 rmSync(marker);rmSync(join(source,'node_modules/fflate'),{recursive:true});
 const ready=spawnSync('sh',['-c',prefix+'ready=1\n'+block+'printf ready > "$MARKER"\n'],{cwd:source,env,encoding:'utf8'});
 assert.notEqual(ready.status,0);assert.match(ready.stderr,/fflate/);assert.throws(()=>readFileSync(marker));assert.equal(readFileSync(log,'utf8').split('\n').filter(Boolean).length,1);
}));

// Import only the declared libraries, never start services or load user settings.
import {readFileSync,statSync,realpathSync} from 'node:fs';
import {dirname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=file=>JSON.parse(readFileSync(resolve(root,file),'utf8'));
let current='manifest';
try{
 const runtime=read('packaging/runtime-packages.json'),application=read('package.json'),lock=read('package-lock.json');
 if(!runtime || Array.isArray(runtime) || !Object.keys(runtime).length)throw Error();
 for(const [name,files] of Object.entries(runtime)){
  if(!/^[a-z0-9][a-z0-9._-]*$/.test(name) || !Array.isArray(files) || !files.length)throw Error();
  current=name;
  const folder=resolve(root,'node_modules',name),manifest=read('node_modules/'+name+'/package.json');
  const version=lock.packages?.['node_modules/'+name]?.version;
  if(!version || manifest.version!==version || !application.dependencies?.[name])throw Error();
  for(const file of ['package.json','LICENSE',...files]){
   const path=resolve(folder,file);
   if(!path.startsWith(folder+sep) || !realpathSync(path).startsWith(realpathSync(folder)+sep) || !statSync(path).isFile())throw Error();
  }
  // Resolution must stay inside this release rather than finding a parent installation.
  if(!realpathSync(fileURLToPath(import.meta.resolve(name))).startsWith(realpathSync(folder)+sep))throw Error();
  await import(name);
 }
}catch{
 if(!process.argv.includes('--quiet'))console.error('Runtime dependency is missing, invalid or does not match package-lock: '+current);
 process.exitCode=1;
}

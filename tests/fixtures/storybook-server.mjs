import {createServer} from 'node:http';
import {readFile,cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
// Test the completed bundle: dev-server reloads must not reset a wizard mid-test.
export async function storybookServer(){
 if(process.env.STORYBOOK_URL)return {base:process.env.STORYBOOK_URL,close:async()=>{}};
 const source=fileURLToPath(new URL('../../storybook-static/',import.meta.url)),root=await mkdtemp(join(tmpdir(),'fg-storybook-test-'));
 try{await cp(source,root,{recursive:true});}catch(error){await rm(root,{recursive:true,force:true});throw error;}
 const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
 const server=createServer(async(req,res)=>{try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!path.startsWith(resolve(root)+sep))throw Error('Invalid asset path.');
  const bytes=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)] || 'application/octet-stream'});res.end(bytes);
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 return {base:`http://127.0.0.1:${server.address().port}`,close:async()=>{try{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}finally{await rm(root,{recursive:true,force:true});}}};
}

import {statSync} from 'node:fs';
import {openCatalogDatabase} from './domain-catalog-db.js';
let catalog,key;
process.on('disconnect',()=>{catalog?.close();process.exit(0);});
process.on('message',message=>{
 const {id,path,signature,query}=message;
 try{
  const info=statSync(path),next=path+':'+signature+':'+info.ino+':'+info.mtimeMs+':'+info.size;
  if(next!==key){catalog?.close();catalog=null;catalog=openCatalogDatabase(path);if(catalog.metadata.signature!==signature)throw Error('Stale catalog');key=next;}
  const result=catalog.search(query);
  if(process.connected)process.send({id,result},()=>{});
 }catch(error){catalog?.close();catalog=null;key=null;if(process.connected)process.send({id,error:true,...(Number.isInteger(error.errcode)?{errcode:error.errcode}:{})},()=>{});}
});

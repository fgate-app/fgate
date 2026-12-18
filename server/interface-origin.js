const devOrigins=new Set(['http://127.0.0.1:5173','http://localhost:5173']);
// Host is validated separately before this policy. Forwarded headers confer no trust.
export function isInterfaceOrigin(origin,host){
 if(origin===undefined)return true;
 if(typeof origin!=='string' || !/^https?:\/\/[^/?#\\\s]+$/i.test(origin))return false;
 try{
  const value=new URL(origin);if(value.username||value.password)return false;
  return devOrigins.has(value.origin) || value.origin===new URL(value.protocol+'//'+host).origin;
 }catch{return false;}
}

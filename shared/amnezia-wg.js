// Names accepted by mihomo's WireGuard outbound, not shell commands or files.
export const amneziaWgFields={
 Jc:'jc',Jmin:'jmin',Jmax:'jmax',S1:'s1',S2:'s2',S3:'s3',S4:'s4',
 H1:'h1',H2:'h2',H3:'h3',H4:'h4',I1:'i1',I2:'i2',I3:'i3',I4:'i4',I5:'i5',
 J1:'j1',J2:'j2',J3:'j3',Itime:'itime',HeaderProtectionKey:'header-protection-key',
 ContentPaddingAddition:'content-padding-addition',RekeyAfterTime:'rekey-after-time',
 RekeyTimeout:'rekey-timeout',RejectAfterTime:'reject-after-time',KeepaliveTimeout:'keepalive-timeout',
 MaxHandshakeAttempts:'max-handshake-attempts',RandomTrailers:'random-trailers',DisableCookies:'disable-cookies',
};
const integer=new Set(['jc','jmin','jmax','s1','s2','s3','s4','itime']);
const boolean=new Set(['random-trailers','disable-cookies']);
const v3=new Set(['HeaderProtectionKey','ContentPaddingAddition','RekeyAfterTime','RekeyTimeout','RejectAfterTime','KeepaliveTimeout','MaxHandshakeAttempts','RandomTrailers','DisableCookies'].map(key=>amneziaWgFields[key]));
const fail=()=>{throw new Error('Invalid or unsupported AmneziaWG parameters.');};
export function normalizeAmneziaWg(input){
 if(!input || typeof input!=='object' || Array.isArray(input))fail();
 const result={};
 for(const [key,value] of Object.entries(input)){
  if(key==='version'){
   if(![1,2,3].includes(Number(value)) || !/^[123]$/.test(String(value)))fail();result.version=Number(value);
  }else if(!Object.values(amneziaWgFields).includes(key))fail();
  else if(integer.has(key)){
   if(!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value)>2147483647)fail();result[key]=Number(value);
  }else if(boolean.has(key)){
   if(![true,false,'true','false','0','1',0,1].includes(value))fail();result[key]=[true,'true','1',1].includes(value);
  }else{
   if(!['string','number'].includes(typeof value) || !String(value) || String(value).length>4096 || /[\r\n\0]/.test(String(value)))fail();
   result[key]=String(value);
   if(/^h[1-4]$/.test(key)){
    const parts=result[key].split('-');
    if(parts.length>2 || parts.some(n=>!/^\d+$/.test(n) || Number(n)>4294967295) || parts.length===2 && Number(parts[0])>Number(parts[1]))fail();
   }
  }
 }
 if(result.jmin!==undefined && result.jmax!==undefined && result.jmin>result.jmax)fail();
 if(Object.keys(result).some(k=>v3.has(k)) && result.version!==3)fail();
 if(result.version===3 && ['j1','j2','j3','itime'].some(k=>Object.hasOwn(result,k)))fail();
 return result;
}

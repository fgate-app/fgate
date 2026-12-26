// Only configuration compatibility: transport cryptography stays in mihomo.
const invalid=key=>{throw Error('Invalid mihomo proxy option: '+key);};
const bytes=value=>new TextEncoder().encode(value).length;
const sudokuV1Only=['aead-method','enable-pure-downlink','custom-table','custom-tables','http-mask','http-mask-mode','http-mask-tls','http-mask-host','path-root','multiplex','http-mask-multiplex'];
export function validateVersionedProxy(p){
 if(p.type==='snell'){
  const version=p.version || 1;
  if(![1,2,3,4,5,6].includes(version))invalid('version');
  if(p.userkey && (version!==6 || bytes(p.userkey)>255))invalid('userkey');
  if(p.mode && (version!==6 || !['default','unshaped','unsafe-raw'].includes(p.mode)))invalid('mode');
  if(version===6){
   if(bytes(p.psk)<12 || bytes(p.psk)>255)invalid('psk');
   if(['tls','http'].includes(p['obfs-opts']?.mode))invalid('obfs-opts');
  }
  if(version<3 && p.udp===true)invalid('udp');
 }
 if(p.type==='sudoku'){
  if(p['padding-rate']!==undefined && (p['padding-rate']<0 || p['padding-rate']>1))invalid('padding-rate');
  const legacy=['padding-min','padding-max'].filter(key=>p[key]!==undefined);
  for(const key of legacy)if(p[key]<0 || p[key]>100)invalid(key);
  if(p['padding-min']!==undefined && p['padding-max']!==undefined && p['padding-min']>p['padding-max'])invalid('padding-max');
  if(legacy.length && (p['padding-rate']!==undefined || p['server-key']))throw Error('Choose padding-rate explicitly; legacy Sudoku padding bounds cannot be combined with it or with Sudoku v2.');
  if(p.httpmask){
   const fields={disable:'boolean',mode:'string',tls:'boolean',host:'string','path-root':'string',multiplex:'string'};
   for(const [key,value] of Object.entries(p.httpmask))if(!Object.hasOwn(fields,key) || typeof value!==fields[key])invalid('httpmask');
  }
  if(p['server-key']){
   if(!/^[A-Za-z0-9_-]{43}$/.test(p['server-key']) || !/^[A-Za-z0-9_-]{43}$/.test(p.key))throw Error('Sudoku v2 requires 32-byte base64url server and user keys without padding.');
   for(const key of sudokuV1Only)if(p[key]!==undefined)invalid(key);
   if(p['table-type']!==undefined && !['','ascii','entropy','prefer_ascii','prefer_entropy'].includes(p['table-type']))invalid('table-type');
   if(p['udp-mode']!==undefined && !['on','off','force'].includes(p['udp-mode']))invalid('udp-mode');
   if(p.conns!==undefined && (p.conns<0 || p.conns>64))throw Error('Sudoku connection pool must be between 0 and 64.');
   if(p.httpmask && (p.httpmask.mode || p.httpmask['path-root'] || p.httpmask.multiplex))invalid('httpmask');
   if(p.httpmask?.host?.includes('/'))invalid('httpmask');
   if(p['udp-mode']==='force' && p.httpmask && !p.httpmask.disable && !p.httpmask.tls)invalid('httpmask');
  }else if(p['server-key']!==undefined || p['udp-mode']!==undefined || p.conns!==undefined)throw Error('Sudoku v2 settings require a server public key.');
 }
}

export const needsMihomoVersionCheck=proxies=>proxies.some(p=>p.type==='naive' || p.type==='snell' && (p.version===6 || p.userkey || p.mode) || p.type==='sudoku' && ['server-key','padding-rate','padding-min','padding-max'].some(key=>p[key]!==undefined));
export function mihomoCompatibilityError(proxies,version){
 const parts=/^v?(\d+)\.(\d+)\.(\d+)(?:$|[+-])/.exec(version || '');
 const modern=parts && (Number(parts[1])>1 || Number(parts[1])===1 && (Number(parts[2])>19 || Number(parts[2])===19 && Number(parts[3])>=36));
 if(!modern && proxies.some(p=>p.type==='naive'))return 'This mihomo build does not support NaiveProxy. Update mihomo to version 1.19.36 or newer with NaiveProxy support.';
 if(!modern && proxies.some(p=>p.type==='snell' && (p.version===6 || p.userkey || p.mode) || p.type==='sudoku' && (p['server-key'] || p['padding-rate']!==undefined)))return 'These gateway settings require mihomo 1.19.36 or newer. Update mihomo before enabling this gateway.';
 if(modern && proxies.some(p=>p.type==='sudoku' && (p['padding-min']!==undefined || p['padding-max']!==undefined)))return 'This mihomo version no longer supports Sudoku padding-min/padding-max. Set padding-rate explicitly before updating.';
 if(!parts && needsMihomoVersionCheck(proxies))return 'Could not verify mihomo compatibility. The previous configuration has been preserved.';
 return null;
}

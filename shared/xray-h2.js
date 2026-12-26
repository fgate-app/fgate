// Xray 26.12.22 parses h2Params into Go's net/http.HTTP2Config. Do not invent
// tuning defaults here: smaller receive windows can limit high-latency links.
const numericFields={
 maxconcurrentstreams:[1,4294967295],
 maxdecoderheadertablesize:[1,4294967295],
 maxencoderheadertablesize:[1,4294967295],
 maxreadframesize:[16384,16777215],
 maxreceivebufferperconnection:[65535,2147483647],
 maxreceivebufferperstream:[1,2147483647],
 sendpingtimeout:[1,Number.MAX_SAFE_INTEGER],
 pingtimeout:[1,Number.MAX_SAFE_INTEGER],
 writebytetimeout:[1,Number.MAX_SAFE_INTEGER],
};
const fail=()=>{throw Object.assign(Error('Invalid XHTTP HTTP/2 settings. Check supported field names, integer limits and timeout values in nanoseconds.'),{code:'XHTTP_SETTINGS_INVALID'});};
export function validateXhttpH2(value){
 if(!value || typeof value!=='object' || Array.isArray(value))fail();
 const seen=new Set();
 for(const [name,v] of Object.entries(value)){
  const key=name.toLowerCase();
  if(seen.has(key))fail();seen.add(key);
  if(key==='strictmaxconcurrentrequests'){if(typeof v!=='boolean')fail();}
  // Keep the HTTP/2 protocol's cipher restrictions; this is not a TLS bypass.
  else if(key==='permitprohibitedciphersuites'){if(v!==false)fail();}
  else{
   const bounds=Object.hasOwn(numericFields,key)?numericFields[key]:null;
   if(!bounds || !Number.isSafeInteger(v) || v!==0 && (v<bounds[0] || v>bounds[1]))fail();
  }
 }
 return value;
}

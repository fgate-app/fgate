import net from 'node:net';
// Only aggregate stage evidence leaves a private native Geph trial.
export function gephLogEvidence(lines=[],{since=0}={}){
 const evidence={brokerRequest:false,brokerResponse:false,connectToken:false,exitRoute:false,routeFetchFailed:false,authenticationFailed:false,rateLimited:false,requestFailed:false};
 for(const line of lines){
  let row;try{row=JSON.parse(line);}catch{continue;}
  if(since && !(Date.parse(row?.timestamp)>=since))continue;
  const message=row?.fields?.message;
  if(typeof message!=='string')continue;
  if(message==='calling broker through http')evidence.brokerRequest=true;
  if(message==='response received through http')evidence.brokerResponse=true;
  if(message==='CONN TOKEN')evidence.connectToken=true;
  if(message.startsWith('exit route obtained:'))evidence.exitRoute=true;
  if(message==='failed to get fresh exit route')evidence.routeFetchFailed=true;
  const error=[message,row.fields?.err,row.fields?.error].filter(x=>typeof x==='string').join(' ');
  if(/authentication failed|invalid credential/i.test(error))evidence.authenticationFailed=true;
  if(/rate[ _-]?limit|too many requests/i.test(error))evidence.rateLimited=true;
  if(/cannot send request to front|failed to get fresh exit route/i.test(error))evidence.requestFailed=true;
 }
 return evidence;
}
export function gephSessionEvidence(info){
 const rows=Array.isArray(info?.sessions)?info.sessions:[];
 return {connected:info?.state==='Connected' && rows.length>0,sessions:rows.map(row=>({bridge:row.bridge!=null,country:/^[A-Z]{2,3}$/.test(row.exit?.country||'')?row.exit.country:null,transports:['sosistab3','meeklike','tls','hex','tcp'].filter(name=>String(row.protocol||'').toLowerCase().includes(name))}))};
}
export function freeGephExits(status){
 const value=status?.Ok||status;
 return Object.entries(value?.exits||{}).filter(([,row])=>Array.isArray(row)&&row[2]?.allowed_levels?.some(level=>String(level).toLowerCase()==='free')).map(([hostname,row])=>({hostname,country:row[1]?.country})).filter(row=>/^[A-Z]{2,3}$/.test(row.country||''));
}
export function connectedFreeGephExit(status,info){
 const value=status?.Ok||status,active=info?.sessions?.[0]?.exit;
 if(!active?.c2e_listen)return null;
 return freeGephExits(status).find(row=>value.exits[row.hostname]?.[1]?.c2e_listen===active.c2e_listen)||null;
}

export function gephResearchRpc(path,method,params=[],timeout=3000){return new Promise((resolve,reject)=>{
 let data='',settled=false;const finish=(error,value)=>{if(settled)return;settled=true;socket.destroy();error?reject(error):resolve(value);};
 const socket=net.connect(path,()=>socket.write(JSON.stringify({jsonrpc:'2.0',id:'research',method,params})+'\n'));socket.setTimeout(timeout,()=>finish(Error('Research RPC timed out.')));socket.on('error',()=>finish(Error('Research RPC unavailable.')));socket.on('end',()=>finish(Error('Research RPC closed.')));socket.on('data',chunk=>{data+=chunk;if(data.length>4*1024*1024)return finish(Error('Research RPC response exceeds limit.'));if(data.includes('\n'))try{const reply=JSON.parse(data.split('\n')[0]);reply.error?finish(Error('Research RPC failed.')):finish(null,reply.result);}catch{finish(Error('Research RPC response is invalid.'));}});
});}

import{readFile}from'node:fs/promises';
export function transitKernel(){
 const state={calls:[],routes:new Map(),rules:[],nft:null,up:true,sysctls:new Map(),now:0};
 const missing=()=>Object.assign(Error('No such file or directory'),{stderr:'No such file or directory'});
 state.run=async(command,args)=>{
  state.calls.push([command,args]);
  if(command==='ip'){
   if(args.includes('link'))return JSON.stringify(state.up?[{ifindex:20,flags:['UP']}]:[]);
   if(args.includes('rule')){
    if(args.includes('show'))return JSON.stringify(state.rules);
    const priority=Number(args[args.indexOf('priority')+1]);
    if(args.includes('add'))state.rules.push({priority,fwmark:args[args.indexOf('fwmark')+1].split('/')[0],table:Number(args.at(-1))});
    else state.rules=state.rules.filter(r=>r.priority!==priority);return '';
   }
   if(args.includes('route')){
    if(args.includes('show') && args.includes('all'))return JSON.stringify([...state.routes].flatMap(([table,rows])=>rows.filter(r=>['242',242].includes(r.protocol)).map(row=>({...row,table}))));
    const table=Number(args[args.indexOf('table')+1]),rows=state.routes.get(table)||[];
    if(args.includes('show'))return JSON.stringify(rows);
    if(args.includes('flush')){state.routes.set(table,args.includes('unicast')?rows.filter(r=>r.type==='unreachable'):[]);return '';}
    const value=key=>args.includes(key)?args[args.indexOf(key)+1]:undefined;
    if(args.includes('replace')){
     const unreachable=args.includes('unreachable'),dst=args[unreachable?4:3],metric=Number(value('metric')||0),row={dst,...(unreachable?{type:'unreachable'}:{dev:value('dev'),...(value('via')?{gateway:value('via'),flags:['onlink']}:{})}),metric,protocol:242};
     state.routes.set(table,[...rows.filter(r=>!(r.dst===dst && Number(r.metric||0)===metric)),row]);
    }
    if(args.includes('del'))state.routes.set(table,rows.filter(r=>r.type==='unreachable'));return '';
   }
  }
  if(command==='sysctl'){
   if(args[0]==='-n')return args.slice(1).map(key=>state.sysctls.get(key) ?? (key.endsWith('rp_filter')?'2':key.endsWith('ip_forward')?'1':'0')).join('\n');
   const [key,value]=args[1].split('=');state.sysctls.set(key,value);return '';
  }
  if(command==='nft'){
   if(args.includes('--check'))return '';
   if(args.includes('-f')){state.nft={nftables:[{table:{name:'freedomgate_transit'}},{rule:{expr:[{fixture:await readFile(args.at(-1),'utf8')}]}}]};return '';}
   if(args.includes('set'))return JSON.stringify({nftables:[{set:{name:'clients',elem:[]}}]});
   if(!state.nft)throw missing();return JSON.stringify(state.nft);
  }
  return '';
 };
 return state;
}

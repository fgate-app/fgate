import {CdnRangesResearch} from './cdn-ranges.mjs';
const args=process.argv.slice(2),ips=[];let directory,update=false;
for(let i=0;i<args.length;i++){
 if(args[i]==='--directory')directory=args[++i];
 else if(args[i]==='--ip')ips.push(args[++i]);
 else if(args[i]==='--update')update=true;
 else throw Error('Usage: --directory PATH [--update] [--ip ADDRESS]');
}
const cache=new CdnRangesResearch({directory});let result=null;
if(update){try{await cache.update();result={ok:true};}catch(error){result={ok:false,code:error.code || 'CDN_UPDATE_FAILED'};process.exitCode=1;}}
const snapshot=cache.snapshot();console.log(JSON.stringify({update:result,metadata:snapshot.metadata,lookups:ips.map(ip=>({ip,...snapshot.lookup(ip)}))},null,2));

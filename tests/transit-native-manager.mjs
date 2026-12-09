import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir} from 'node:fs/promises';
import {transitConfig} from '../shared/network-transit.js';
import {TransitNetwork} from '../server/transit-network.js';
const exec=promisify(execFile),directory=process.argv[2];await mkdir(directory,{recursive:true});
const runtime=new TransitNetwork({run:async(command,args)=>(await exec(command,args)).stdout.trim(),runDir:directory,stateDir:directory});
const mode=process.env.FG_TRANSIT_MODE || 'manual';
const config=transitConfig({client:{subnet:'10.20.0.1/24'},transit:{enabled:true,mode,interface:'lan0',subnets:mode==='manual'?['192.168.77.0/24','192.168.88.0/24']:[],returnGateway:'192.168.77.1',routeId:'builtin-auto'}},[{name:'lan0',addresses:['192.168.77.2/24']},{name:'out0',addresses:['10.99.0.1/24']},{name:'ap0',addresses:['10.20.0.1/24']}]);
if(process.argv[3]==='persistent-suspend'){await runtime.recover(value=>value);await runtime.suspend({persistent:true});}
else if(process.argv[3]==='recover-only'){await runtime.recover(value=>value);if(!runtime.config.suspended)throw Error('Persistent suspension was lost.');}
else if(process.argv[3]==='disable'){await runtime.recover(value=>value);await runtime.apply({...config,enabled:false});}
else if(process.argv[3]==='suspend'){await runtime.recover(value=>value);await runtime.suspend();}
else if(process.argv[3]==='rollback'){await runtime.recover(value=>value);try{await runtime.apply({...config,excludedSources:['invalid']});throw Error('Invalid firewall was accepted.');}catch(error){if(!String(error.message).includes('nft'))throw error;}if(!runtime.config.enabled)throw Error('Rollback lost the active configuration.');}
else await runtime.recover(value=>value).then(()=>runtime.apply(config));
console.log('Transit manager: '+(process.argv[3] || 'apply'));

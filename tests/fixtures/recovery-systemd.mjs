// Only launched by the isolated systemd acceptance fixture, never an app unit.
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {RecoveryJob} from '../../server/recovery-job.js';
import {AppliedNetwork} from '../../server/applied-network.js';
const folder=process.env.FG_RECOVERY_FIXTURE;
if(process.platform!=='linux' || !/^\/var\/tmp\/fg-recovery-systemd-[\w-]+$/.test(folder||''))throw Error('An isolated fixture directory is required.');
let previous={};try{previous=JSON.parse(readFileSync(folder+'/snapshot.json','utf8'));}catch{}
const applied=new AppliedNetwork({stateDir:folder,bootId:readFileSync(folder+'/boot-id','utf8').trim()});await applied.load();
let stopping=false,runs=previous.runs||0,starts=(previous.starts||0)+1;
const save=()=>writeFileSync(folder+'/snapshot.json',JSON.stringify({pid:process.pid,runs,starts,stopped:applied.stopped}),{mode:0o600});
const job=new RecoveryJob({allowed:()=>!stopping&&!applied.stopped,delays:[10],run:async()=>{runs++;save();return {ok:true};}});
job.request({immediate:true});save();
const timer=setInterval(async()=>{try{if(JSON.parse(readFileSync(folder+'/command.json','utf8')).stop===true){unlinkSync(folder+'/command.json');await applied.stop();job.stop();save();}}catch{}},20);
process.on('SIGTERM',()=>{stopping=true;clearInterval(timer);void job.close().then(()=>{save();process.exit(0);});});

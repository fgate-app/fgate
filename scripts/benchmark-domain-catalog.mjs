// Run each implementation in a separate process with the same public catalog.
// This measures this module only, not the live server's complete memory usage.
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=resolve(process.argv[2] || '.'),state=process.env.FREEDOMGATE_STATE_DIR;
if(!state)throw new Error('FREEDOMGATE_STATE_DIR is required.');
const api=await import(pathToFileURL(join(root,'server/domain-lists.js')));
const memory=()=>{global.gc?.();const m=process.memoryUsage();return Object.fromEntries(Object.entries(m).map(([k,v])=>[k,Math.round(v/1048576*100)/100]));};
const before=memory(),started=performance.now(),status=api.domainListsStatus(),statusMs=performance.now()-started;
if(!status.loaded)throw new Error('Catalog did not load.');
const afterStatus=memory(),queries=['you','telegram','192.0.2','x','сайт.рф','google','full:','2001:'];
const times=[],results=[],semanticResults=[];
for(let run=0;run<3;run++)for(const query of queries){const start=performance.now(),hits=api.searchDomainPresets(query);times.push({run,query,ms:Math.round((performance.now()-start)*100)/100});semanticResults.push(createHash('sha256').update(JSON.stringify(hits.map(({match,...preset})=>preset))).digest('hex'));results.push(createHash('sha256').update(JSON.stringify(hits)).digest('hex'));}
for(const preset of status.presets.filter(p=>p.available).slice(0,20))api.domainListDomains(preset.id);
const afterSearch=memory(),index=join(state,'domain-lists/catalog-search.sqlite');
console.log(JSON.stringify({node:process.version,catalogBytes:statSync(join(state,'domain-lists/catalog.json')).size,catalogSha256:createHash('sha256').update(readFileSync(join(state,'domain-lists/catalog.json'))).digest('hex'),presets:status.presets.length,before,afterStatus,afterSearch,statusMs:Math.round(statusMs),times,results,semanticResults,indexBytes:(()=>{try{return statSync(index).size;}catch{return 0;}})(),maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024*100)/100}));

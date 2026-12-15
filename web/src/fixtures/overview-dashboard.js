// Synthetic, deterministic history. Each byte belongs to one matched rule;
// daily/week/month views aggregate the same hourly records, never real telemetry.
const GiB=1024**3,hour=3600000,day=24*hour,end=Date.UTC(2026,11,15);
export const overviewRules=[
 {id:'youtube',name:'YouTube',color:'blue'},
 {id:'telegram',name:'Telegram',color:'violet'},
 {id:'netflix',name:'Netflix',color:'teal'},
 {id:'work',labelKey:'overview.fixture.work',color:'amber'},
 {id:'social',labelKey:'overview.fixture.social',color:'rose'},
 {id:'updates',labelKey:'overview.fixture.updates',color:'lime'},
];
const hours=Array.from({length:30*24},(_,index)=>{
 const time=end-30*day+index*hour,h=index%24,d=Math.floor(index/24),weekday=new Date(time).getUTCDay(),working=weekday!==0 && weekday!==6;
 const evening=Math.exp(-(((h-20)/3)**2)),midday=Math.exp(-(((h-13)/4)**2)),jitter=.82+((d*13+h*7)%19)/40;
 const volume=[(.12+1.8*evening+.35*midday)*jitter,(.05+.13*midday+.12*evening)*jitter,(.02+2.4*evening)*(d%3===0?1.3:.65),(.02+(working?1.45:.12)*midday)*jitter,(.03+.28*midday+.32*evening)*jitter,.02+(d%5===0 && h===3?4.2:0)+(h===11?.26:0)];
 return {time,values:Object.fromEntries(overviewRules.map((rule,i)=>[rule.id,Math.round(volume[i]*GiB)]))};
});
const days=Array.from({length:30},(_,index)=>({time:end-(30-index)*day,values:Object.fromEntries(overviewRules.map(rule=>[rule.id,hours.slice(index*24,index*24+24).reduce((n,bucket)=>n+bucket.values[rule.id],0)]))}));
export const overviewRulePeriods={day:{buckets:hours.slice(-24)},week:{buckets:days.slice(-7)},month:{buckets:days}};
export const emptyRulePeriods=Object.fromEntries(Object.entries(overviewRulePeriods).map(([period,data])=>[period,{buckets:data.buckets.map(bucket=>({time:bucket.time,values:{}}))}]));
export const overviewSamples=Array.from({length:61},(_,i)=>({time:end-(60-i)*5000,download:(9+Math.sin(i/4)*3+Math.cos(i/2)*1.4)*1024**2,upload:(1.1+Math.sin(i/5)*.5)*1024**2,cpu:14+Math.sin(i/6)*5+(i>36 && i<42?9:0),memory:38+Math.sin(i/16)*1.4}));
const dnsSamples=Array.from({length:24},(_,i)=>({time:end-(24-i)*hour,queries:1400+Math.round((1+Math.sin(i/3))*1800),blocked:220+Math.round((1+Math.sin(i/3+.3))*300)}));
export const overviewMetrics={
 traffic:{available:true,uploadRate:1.1*1024**2,downloadRate:9*1024**2,uploadTotal:12*GiB,downloadTotal:148*GiB,connections:142,topProxies:[{id:'europe',name:'Europe',download:64*GiB,upload:5.4*GiB},{id:'usa',name:'USA',download:38*GiB,upload:3*GiB},{id:'direct',name:'Direct',download:25*GiB,upload:1.8*GiB},{id:'tor',name:'Tor',download:8*GiB,upload:1.2*GiB},{id:'backup',name:'Backup',download:3*GiB,upload:.6*GiB}]},
 adguard:{available:true,interval:hour,queries:dnsSamples.reduce((n,row)=>n+row.queries,0),blocked:dnsSamples.reduce((n,row)=>n+row.blocked,0),samples:dnsSamples},
 counts:{gateways:8,devices:12,accessPoints:2},
};

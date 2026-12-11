// Deterministic smooth bursts: no counters, measurements or network requests.
const mix=x=>{const n=Math.sin(x*127.1+311.7)*43758.5453;return n-Math.floor(n);};
const smooth=x=>x*x*(3-2*x);
function noise(t,scale,salt){const slot=Math.floor(t/scale),part=t/scale-slot;return mix(slot+salt)*(1-smooth(part))+mix(slot+1+salt)*smooth(part);}
export function demoTrafficAt(time){
 const t=time/1000;let download=16000+noise(t,12,11)*60000,upload=7000+noise(t,9,31)*15000;
 // Overlapping sessions emulate browsing, media chunks and larger downloads.
 for(const [period,salt,maxRate] of [[31,7,2200000],[67,29,4200000],[13,53,620000]]){
  const slot=Math.floor(t/period);
  for(const index of [slot-1,slot]){
   const start=index*period+mix(index+salt)*period*.55,duration=4+mix(index+salt+9)*period*.48;
   const phase=(t-start)/duration;if(phase<0||phase>1)continue;
   const envelope=Math.min(1,phase*5)*Math.min(1,(1-phase)*4);
   const rate=maxRate*(.2+mix(index+salt+4)*.8)*envelope*(.72+noise(t,2.8,salt)*.28);
   download+=rate;upload+=rate*(.018+mix(index+salt+33)*.045);
  }
 }
 // Independent uploads (messages, photo sync) need not mirror downloads.
 upload+=Math.max(0,noise(t,8,93)-.58)*340000;
 return {downloadRate:Math.round(download),uploadRate:Math.round(upload)};
}

export function demoPingAt(id,base,time){
 let salt=0;for(const char of id)salt=(salt*31+char.charCodeAt(0))%10007;
 const t=time/1000,jitter=noise(t,7,salt)*12-6;
 const congestion=Math.max(0,noise(t,19,salt+71)-.7)*Math.max(30,base*.35);
 return Math.max(2,Math.round(base+jitter+congestion));
}

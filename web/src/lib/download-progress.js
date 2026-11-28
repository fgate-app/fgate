export function downloadFraction(value){return value && Number.isFinite(value.totalBytes) && value.totalBytes>0 && Number.isFinite(value.receivedBytes)?Math.max(0,Math.min(1,value.receivedBytes/value.totalBytes)):null;}
export function downloadActive(value){return value && ['downloading','waiting'].includes(value.state);}
export function downloadLabel(value,now,t){
 if(!value)return '';
 const mib=bytes=>(Math.max(0,bytes||0)/1048576).toFixed(1);
 const amount=mib(value.receivedBytes)+(value.totalBytes?' / '+mib(value.totalBytes):'')+' MiB';
 return value.state==='waiting'?amount+' · '+t('Waiting for data: {seconds} s',{seconds:Math.max(0,Math.floor((now-value.lastProgressAt)/1000))}):amount;
}

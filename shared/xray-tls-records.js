// A single product profile, not a free-form FinalMask editor.
export const tlsRecordSettings=Object.freeze({packets:'tlshello',length:100,delay:0,maxSplit:2});
export const tlsRecordMask=()=>({tcp:[{type:'fragment',settings:{...tlsRecordSettings}}]});
const object=value=>value && typeof value==='object' && !Array.isArray(value);
const exact=(value,keys)=>object(value) && Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
export function normalizeTlsRecordMask(stream,{flow='',mux,encryption='none'}={}){
 if(Object.keys(stream).some(key=>key.toLowerCase()==='finalmask' && key!=='finalmask'))throw Error('Use the supported finalmask field for TLS record splitting.');
 if(stream.finalmask===undefined)return undefined;
 const mask=stream.finalmask,row=mask?.tcp?.[0],settings=row?.settings;
 if(!exact(mask,['tcp']) || !Array.isArray(mask.tcp) || mask.tcp.length!==1 || !exact(row,['type','settings']) || row.type!=='fragment' || !exact(settings,['packets','length','delay','maxSplit']) || Object.keys(tlsRecordSettings).some(key=>settings[key]!==tlsRecordSettings[key]))throw Error('Unsupported TLS record splitting settings. Only the two-record profile is supported.');
 if(stream.network!=='tcp' || stream.security!=='tls' || flow || encryption!=='none' || mux?.enabled || stream.tcpSettings?.header && stream.tcpSettings.header.type!=='none')throw Error('TLS record splitting requires VLESS TCP/TLS without flow, Mux, VLESS encryption or transport headers.');
 return tlsRecordMask();
}

export function supportsTlsRecordRuntime(info){const parts=/^v?(\d+)\.(\d+)\.(\d+)(?:$|[-.])/.exec(info?.version || '');return info?.state==='ok' && !!parts && (Number(parts[1])*10000+Number(parts[2])*100+Number(parts[3]))>=261109;}

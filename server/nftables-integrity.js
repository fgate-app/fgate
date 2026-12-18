// Read with nft -j -s -t: counters and learned elements are runtime data.
// Kernel handles and command metadata are not part of the installed policy.
export function nftablesSignature(text,{table}={}){
 const value=JSON.parse(text);
 if(!Array.isArray(value?.nftables) || table && !value.nftables.some(row=>row.table?.family==='inet' && row.table.name===table))throw Error('Invalid nftables state.');
 const clean=value=>Array.isArray(value)?value.map(clean):value && typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!['handle','metainfo'].includes(key)).map(([key,item])=>[key,clean(item)])):value;
 return JSON.stringify(value.nftables.filter(row=>!row.metainfo).map(clean));
}

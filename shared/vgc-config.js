import {Gunzip} from 'fflate';

const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const limit=262144,encodedLimit=16384;
const invalid=()=>{throw Error('Invalid VGC configuration.');};
const tooLarge=()=>{throw Error('The VGC configuration is too large.');};
export const vgcNotice='VGC contains saved configurations, not an updating subscription. WireGuard, Shadowsocks and VLESS are supported; Cloak is not supported.';

// The wrapper is only a carrier. Never request its host or send the key to it.
export function isVgcLink(value){
 if(typeof value!=='string')return false;
 if(/^vgc:/i.test(value.trim()))return true;
 try{const url=new URL(value);return /^https?:$/.test(url.protocol) && /^\/?vgc:/i.test(decodeURIComponent(url.pathname));}catch{return false;}
}
function payload(value){
 let link=value;
 if(/^https?:/i.test(value)){
  const url=new URL(value);
  if(url.username || url.password || url.search || url.hash)invalid();
  link=decodeURIComponent(url.pathname).replace(/^\//,'');
 }
 if(!/^vgc:\/\/[1-9A-HJ-NP-Za-km-z]+$/i.test(link))invalid();
 const encoded=link.slice(6);
 if(encoded.length>encodedLimit)tooLarge();
 let number=0n;
 for(const char of encoded){const digit=alphabet.indexOf(char);if(digit<0)invalid();number=number*58n+BigInt(digit);}
 const bytes=[];
 while(number){bytes.push(Number(number & 255n));number>>=8n;}
 for(const char of encoded){if(char!=='1')break;bytes.push(0);}
 return Uint8Array.from(bytes.reverse());
}
function crc32(bytes){
 let crc=0xffffffff;
 for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
function decompress(bytes){
 if(bytes.length<18 || bytes[0]!==31 || bytes[1]!==139 || bytes[2]!==8 || (bytes[3]&224))invalid();
 const footer=new DataView(bytes.buffer,bytes.byteOffset+bytes.length-8,8),expected=footer.getUint32(4,true);
 if(expected>limit)tooLarge();
 const parts=[];let size=0,finished=false;
 const stream=new Gunzip((part,final)=>{size+=part.length;if(size>limit)tooLarge();parts.push(part);finished=final;});
 stream.onmember=invalid;
 // Small compressed chunks bound temporary inflate allocations even with a forged footer.
 for(let offset=0;offset<bytes.length;offset+=64)stream.push(bytes.subarray(offset,offset+64),offset+64>=bytes.length);
 if(!finished || size!==expected)invalid();
 const output=new Uint8Array(size);let offset=0;
 for(const part of parts){output.set(part,offset);offset+=part.length;}
 if(crc32(output)!==footer.getUint32(0,true))invalid();
 return new TextDecoder('utf-8',{fatal:true}).decode(output);
}
function object(value){if(!value || typeof value!=='object' || Array.isArray(value))invalid();return value;}
function field(value){if(typeof value!=='string' || value.length>4096 || !value.trim() || /[\u0000-\u001f\u007f]/.test(value))invalid();return value;}
function port(value){if(!Number.isInteger(value) || value<1 || value>65535)invalid();return value;}
function host(value){field(value);if(/[\s/@?#\\]/.test(value))invalid();return value.includes(':')?`[${value.replace(/^\[|\]$/g,'')}]`:value;}
function label(name,type){return encodeURIComponent(`${typeof name==='string'?name.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,80):'VGC'} · ${type}`);}
function wireguard(node){
 const iface=object(object(node).Interface),peer=object(node.Peer);
 const fields=(row,keys)=>keys.filter(key=>row[key]!==undefined).map(key=>`${key} = ${field(row[key])}`).join('\n');
 return `[Interface]\n${fields(iface,['PrivateKey','Address','DNS'])}\n[Peer]\n${fields(peer,['PublicKey','PresharedKey','AllowedIPs','Endpoint','PersistentKeepalive'])}`;
}
function shadowsocks(node,name){
 object(node);const auth=btoa(String.fromCharCode(...new TextEncoder().encode(`${field(node.cipher)}:${field(node.password)}`)));
 let prefix='';
 if(node.outline?.prefix!==undefined){
  if(typeof node.outline.prefix!=='string' || node.outline.prefix.length>256)invalid();
  for(const char of node.outline.prefix){const byte=char.charCodeAt(0);if(byte>255)invalid();prefix+=char;}
 }
 // Outline's parser decodes a percent-escaped prefix once more after URL decoding.
 if(/^(%[0-9a-f]{2})+$/i.test(prefix))prefix=Array.from(prefix,char=>'%'+char.charCodeAt(0).toString(16).padStart(2,'0')).join('');
 return `ss://${auth}@${host(node.host)}:${port(node.port)}/?${prefix?'prefix='+encodeURIComponent(prefix):''}#${label(name,'Shadowsocks')}`;
}
function vless(node,name){
 object(node);
 const query=new URLSearchParams({security:'reality',encryption:'none',pbk:field(node.publicKey),headerType:'none',fp:'chrome',type:'tcp',flow:'xtls-rprx-vision',sni:field(node.serverName),sid:field(node.shortId)});
 return `vless://${encodeURIComponent(field(node.id))}@${host(node.address)}:${port(node.port)}?${query}#${label(name,'VLESS')}`;
}
export function vgcRecords(value){
 try{
  const root=object(JSON.parse(decompress(payload(value)))),meta=object(root.config);
  if(meta.version!==1)throw Error('Unsupported VGC configuration version.');
  const records=[];
  if(root.wireguard!==undefined)records.push(wireguard(root.wireguard));
  if(root.shadowsocks!==undefined)records.push(shadowsocks(root.shadowsocks,meta.name));
  if(root.protocol0!==undefined)records.push(vless(root.protocol0,meta.name));
  if(!records.length)throw Error('The VGC configuration contains no supported connections. Cloak is not supported.');
  return records;
 }catch(error){
  if(['Invalid VGC configuration.','Unsupported VGC configuration version.','The VGC configuration is too large.','The VGC configuration contains no supported connections. Cloak is not supported.'].includes(error.message))throw error;
  return invalid();
 }
}

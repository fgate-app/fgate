import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {ServiceIconCache,validServiceIcon} from './service-icon-cache.js';
import {faviconDomain} from '../shared/rule-favicon.js';
const revision=createHash('sha256').update('duckduckgo-favicons-v1').digest('hex').slice(0,40);
function rasterType(bytes){
 const format=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':bytes.toString('ascii',0,4)==='RIFF'?'webp':null;
 if(!format)return null;
 const record={format,size:bytes.length,sha:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
 return validServiceIcon(bytes,record)?'image/'+format:null;
}
export function faviconType(bytes){
 if(!Buffer.isBuffer(bytes) || !bytes.length || bytes.length>262144)return null;
 const raster=rasterType(bytes);if(raster)return raster;
 if(bytes.length<22 || bytes.readUInt16LE(0)!==0 || bytes.readUInt16LE(2)!==1)return null;
 const count=bytes.readUInt16LE(4);if(!count || count>64 || 6+count*16>bytes.length)return null;
 for(let index=0;index<count;index++){
  const entry=6+index*16,size=bytes.readUInt32LE(entry+8),offset=bytes.readUInt32LE(entry+12),width=bytes[entry] || 256,height=bytes[entry+1] || 256;
  if(!size || offset<6+count*16 || offset+size>bytes.length)return null;
  const image=bytes.subarray(offset,offset+size);
  const dib=image.length>=40 && image.readUInt32LE(0)>=40 && image.readUInt32LE(0)<=image.length && image.readInt32LE(4)===width && Math.abs(image.readInt32LE(8))===height*2;
  const png=rasterType(image)==='image/png' && image.readUInt32BE(16)===width && image.readUInt32BE(20)===height;
  if(!dib && !png)return null;
 }
 return 'image/x-icon';
}
export class RuleFaviconCache extends ServiceIconCache{
 constructor(options={}){super({...options,manifest:{revision,icons:{}}});this.root=join(this.root,'..','rule-favicons');}
 record(domain){return typeof domain==='string' && faviconDomain(domain)===domain?{revision,format:'ico'}:null;}
 cacheId(domain){return createHash('sha256').update(domain).digest('hex');}
 valid(bytes){return !!faviconType(bytes);}
 url(domain){return 'https://icons.duckduckgo.com/ip3/'+domain+'.ico';}
}

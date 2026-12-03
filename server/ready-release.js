import {verify,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const releaseRepository='fgate-app/fgate';
export const releasePlatform=(arch=process.arch)=>({arm64:'linux-arm64',x64:'linux-amd64'}[arch]);
export function verifiedRelease(index,signature,{key=readFileSync(new URL('../packaging/release-signing.pem',import.meta.url)),platform=releasePlatform()}={}){
 const bytes=Buffer.from(index);
 if(bytes.length>1024*1024 || !verify(null,bytes,key,Buffer.from(signature,'base64')))throw Error('Invalid release signature.');
 const row=JSON.parse(bytes);
 if(row.schema!==1 || !/^\d+\.\d+\.\d+$/.test(row.version) || !/^[a-f0-9]{40}$/.test(row.commit))throw Error('Invalid release inventory.');
 const asset=row.assets?.[platform];
 if(!asset || asset.name!==`freedomgate-${row.version}-${platform}.tar.gz` || !/^[a-f0-9]{64}$/.test(asset.sha256) || !Number.isSafeInteger(asset.size) || asset.size<1 || asset.size>2*1024**3)throw Error('Unsupported or invalid release asset.');
 return {...row,platform,asset};
}
export function verifyReleaseArchive(bytes,asset){if(bytes.length!==asset.size || createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('Release archive checksum mismatch.');}
export const releaseAssetUrl=(version,name)=>`https://github.com/${releaseRepository}/releases/download/v${version}/${name}`;

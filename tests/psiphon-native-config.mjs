import {readFileSync} from 'node:fs';
import {nativeMihomoConfig} from './native-mihomo-config.mjs';
import {ownedPsiphonConfig} from './research/psiphon-config.mjs';
const value=JSON.parse(readFileSync(0,'utf8'));
const outer=JSON.stringify({mihomo:{type:'socks5',server:'127.0.0.1',port:18087,udp:false}});
if(value.kind==='policy')process.stdout.write(nativeMihomoConfig(value.inner?JSON.stringify({mihomo:{type:'http',server:'203.0.113.10',port:18555,username:'research',password:value.password}}):outer,value.inner?{wrapValue:outer}:{}));
else process.stdout.write(JSON.stringify(ownedPsiphonConfig(value)));

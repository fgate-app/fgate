import {gzipSync} from 'node:zlib';
export function base58(bytes){let value=BigInt('0x'+Buffer.from(bytes).toString('hex')),out='';while(value){out='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[Number(value%58n)]+out;value/=58n;}for(const byte of bytes){if(byte)break;out='1'+out;}return out;}
export function vgc(root=vgcFixture()){return 'vgc://'+base58(gzipSync(Buffer.from(JSON.stringify(root))));}
export function vgcFixture(){return {
 config:{version:1,name:'Synthetic VGC'},
 wireguard:{Interface:{PrivateKey:Buffer.alloc(32,1).toString('base64'),Address:'10.2.0.2/32,fd00::2/128',DNS:'1.1.1.1'},Peer:{PublicKey:Buffer.alloc(32,2).toString('base64'),PresharedKey:Buffer.alloc(32,3).toString('base64'),AllowedIPs:'0.0.0.0/0,::/0',Endpoint:'192.0.2.1:51820'}},
 shadowsocks:{host:'192.0.2.2',port:8388,cipher:'chacha20-ietf-poly1305',password:'synthetic-fixture-only',outline:{prefix:'\x16\x03\x01\x00\xa8\x01\x01'}},
 protocol0:{publicKey:Buffer.alloc(32,4).toString('base64url'),id:'00000000-0000-4000-8000-000000000001',shortId:'0123456789ab',address:'192.0.2.3',port:443,serverName:'example.com'},
 cloak:{RemoteHost:'192.0.2.4',RemotePort:443,UID:'synthetic-unused'}
};}

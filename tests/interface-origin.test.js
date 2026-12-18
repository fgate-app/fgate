import test from 'node:test';import assert from 'node:assert/strict';import {isInterfaceOrigin} from '../server/interface-origin.js';
test('same HTTP/HTTPS authority accepts canonical IPv4/IPv6 and effective ports',()=>{
 for(const [host,origin] of [['localhost:8787','http://localhost:8787'],['localhost:8787','https://localhost:8787'],['LOCALHOST:443','https://localhost'],['localhost:80','http://localhost'],['[::1]:443','https://[::1]'],['[0:0:0:0:0:0:0:1]:9443','https://[::1]:9443'],['127.0.0.1:9443','https://127.0.0.1:9443']])assert.equal(isInterfaceOrigin(origin,host),true,origin);
});
test('foreign ports, schemes, credentials, paths and ambiguous Origin are rejected',()=>{
 for(const origin of ['null','https://evil.example','http://localhost:9999','https://localhost:443','file://localhost','ftp://localhost:8787','http://user@localhost:8787','http://localhost:8787/','http://localhost:8787?q=1','http://localhost:8787#x','http://localhost:8787 http://evil.example',' http://localhost:8787',[]])assert.equal(isInterfaceOrigin(origin,'localhost:8787'),false,String(origin));
 assert.equal(isInterfaceOrigin(undefined,'localhost:8787'),true);assert.equal(isInterfaceOrigin('http://localhost:5173','localhost:8787'),true);assert.equal(isInterfaceOrigin('http://127.0.0.1:5173','localhost:8787'),true);assert.equal(isInterfaceOrigin('https://localhost:5173','localhost:8787'),false);
});

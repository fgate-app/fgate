import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import {readFileSync} from 'node:fs';
import {offlinePublicFiles,pwaBuildId} from '../scripts/pwa-build.mjs';
const pwa={name:'freedomgate-pwa',generateBundle(_,bundle){
 const source=readFileSync(new URL('./pwa/sw.js',import.meta.url),'utf8');
 const publicFiles=Object.fromEntries(offlinePublicFiles.map(path=>[path,readFileSync(new URL('./public'+path,import.meta.url))]));
 const id=pwaBuildId(bundle,source,publicFiles);
 this.emitFile({type:'asset',fileName:'sw.js',source:source.replace('__BUILD_ID__',id).replace('__PUBLIC_FILES__',JSON.stringify([...offlinePublicFiles].sort()))});
}};
import { fileURLToPath } from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),plugins:[vue(),pwa],server:{host:'127.0.0.1',proxy:{'/api':'http://127.0.0.1:8787'}}});

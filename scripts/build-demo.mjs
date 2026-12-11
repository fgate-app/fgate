import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,copyFileSync} from 'node:fs';
import {ruleIconServices} from '../shared/rule-icons.js';
import {siYoutube,siTelegram,siNetflix,siDiscord,siGithub,siSpotify} from 'simple-icons';
execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--config','web/demo/vite.config.js','--mode','demo'],{stdio:'inherit'});
mkdirSync('site/demo/icons',{recursive:true});
for(const [id,icon] of Object.entries({youtube:siYoutube,telegram:siTelegram,netflix:siNetflix,discord:siDiscord,github:siGithub,spotify:siSpotify})){
 const key=ruleIconServices({presetIds:[id]})[0]?.icon;
 if(key)writeFileSync('site/demo/icons/'+key+'.svg',icon.svg.replace('<svg ',`<svg fill="#${icon.hex}" `));
}
copyFileSync('web/public/favicon.svg','site/demo/favicon.svg');

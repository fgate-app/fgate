import {siYoutube,siTelegram,siDiscord,siFacebook,siInstagram,siX} from 'simple-icons';
import {ruleIconServices} from '../../../shared/rule-icons.js';
const icons=new Map();
for(const [name,icon] of [['YouTube',siYoutube],['Telegram',siTelegram],['Discord',siDiscord],['Facebook',siFacebook],['Instagram',siInstagram],['Twitter',siX]]){
 const id=ruleIconServices(name==='Twitter'?{presetIds:['twitter']}:{name})[0]?.icon;if(id)icons.set(id,'data:image/svg+xml,'+encodeURIComponent(icon.svg.replace('<svg ',`<svg fill="#${icon.hex}" `)));
}
export const setupServiceIconSource=id=>icons.get(id) || '';

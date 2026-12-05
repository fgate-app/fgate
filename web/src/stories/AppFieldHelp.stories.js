import AppFieldLabel from '../components/AppFieldLabel.vue';
import AppInput from '../components/AppInput.vue';
import AppSwitch from '../components/AppSwitch.vue';
export default {title:'Components/Field help',component:AppFieldLabel,args:{text:'Health check URL',help:'Only this control URL is tested. A failed check does not prove that the gateway cannot reach other websites.'}};
export const Input={render:args=>({components:{AppFieldLabel,AppInput},setup:()=>({args}),template:'<label class="form-section"><AppFieldLabel v-bind="args" /><AppInput model-value="https://www.gstatic.com/generate_204" /></label>'})};
export const Switch={render:args=>({components:{AppSwitch},setup:()=>({args}),template:'<AppSwitch label="DNS query log" :help="args.help" />'})};

export const SwitchLabels={render:()=>({components:{AppSwitch},data:()=>({enabled:false}),template:`<div style="display:grid;gap:var(--space-6);max-width:320px"><AppSwitch v-model="enabled" label="Разрешить резервный шлюз" /><AppSwitch label="A long switch label that wraps across multiple lines on a narrow screen" help="Additional information about this setting." /><AppSwitch label="Small switch" size="s" /><AppSwitch label="Disabled switch" disabled /><AppSwitch label="Hidden switch" hide-label /></div>`})};

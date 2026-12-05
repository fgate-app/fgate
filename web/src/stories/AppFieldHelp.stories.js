import AppFieldLabel from '../components/AppFieldLabel.vue';
import AppInput from '../components/AppInput.vue';
import AppSwitch from '../components/AppSwitch.vue';
export default {title:'Components/Field help',component:AppFieldLabel,args:{text:'Health check URL',help:'Only this control URL is tested. A failed check does not prove that the gateway cannot reach other websites.'}};
export const Input={render:args=>({components:{AppFieldLabel,AppInput},setup:()=>({args}),template:'<label class="form-section"><AppFieldLabel v-bind="args" /><AppInput model-value="https://www.gstatic.com/generate_204" /></label>'})};
export const Switch={render:args=>({components:{AppSwitch},setup:()=>({args}),template:'<AppSwitch label="DNS query log" :help="args.help" />'})};

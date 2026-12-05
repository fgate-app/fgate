import AppDefinitionList from '../components/AppDefinitionList.vue';
export default {
 title:'Components/Definition list',component:AppDefinitionList,
 args:{items:[{label:'Name',value:'John'},{label:'Position',value:'Sales'},{label:'Address',value:null}],direction:'horizontal'},
 render:args=>({components:{AppDefinitionList},setup:()=>({args}),template:'<div style="max-width:760px"><AppDefinitionList v-bind="args" /></div>'}),
};
export const Default={};
export const DiagnosticSource={args:{items:[{label:'Источник',value:'Example list · 1234567'},{label:'Список загружен',value:'2026-12-05'},{label:'Совпавший домен',value:'example.com'}]}};
export const GatewayIdentity={args:{items:[{label:'Тип шлюза',value:'Прокси · Xray'},{label:'Протокол',value:'VLESS'},{label:'IP-адрес',value:'192.0.2.42'},{label:'Провайдер / ASN',value:'Example network · AS64496'}]}};
export const LongContent={args:{items:[{label:'Very long field name that wraps over several lines',value:'A long value that wraps naturally without hiding or truncating any diagnostic information.'},{label:'Address',value:'https://example.com/'+('long-path-'.repeat(18))},{label:'Zero',value:0},{label:'False',value:false},{label:'Empty',value:''}]}};
export const Vertical={args:{direction:'vertical'}};
export const NarrowContainer={render:()=>({components:{AppDefinitionList},template:'<div style="width:280px"><AppDefinitionList :items="[{label:\'Gateway type\',value:\'Proxy · Xray\'},{label:\'Provider / ASN\',value:\'Example network · AS64496\'}]" /></div>'})};
export const CustomValue={args:{items:[{label:'Website',value:'https://example.com'},{label:'Result',value:'Works'}]},render:args=>({components:{AppDefinitionList},setup:()=>({args}),template:'<AppDefinitionList v-bind="args"><template #value="{item}"><a v-if="item.label===\'Website\'" :href="item.value">example.com</a><strong v-else>{{item.value}}</strong></template></AppDefinitionList>'})};

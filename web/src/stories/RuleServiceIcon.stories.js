import RuleServiceIcon from '../components/RuleServiceIcon.vue';
import {serviceIconRemoteUrl} from '../../../shared/rule-icons.js';
export default {title:'Components/Rule Service Icon',component:RuleServiceIcon};
// Storybook has no application API. Production uses the authenticated server cache.
const source=serviceIconRemoteUrl;
export const Examples={render:()=>({components:{RuleServiceIcon},setup:()=>({source,rules:[{name:'YouTube',presetIds:['youtube']},{name:'3xui'},{name:'asus-rt-ac86u'},{name:'Two services',presetIds:['youtube','telegram']},{name:'Three services',presetIds:['youtube','telegram','netflix']},{name:'Four services',presetIds:['youtube','telegram','netflix','spotify']},{name:'All unknown',presetIds:['unknown-a','unknown-b','unknown-c']},{name:'Mixed unknown',presetIds:['unknown-a','unknown-b','youtube','unknown-c']},{name:'Unknown IP',entries:['192.0.2.1']},{name:'VK',presetIds:['vk']},{name:'Wikipedia',presetIds:['wikipedia']},{name:'GitHub',presetIds:['github']},{name:'Mixed',presetIds:['youtube','github']}]}),template:'<div style="display:grid;gap:var(--space-4)"><div v-for="rule in rules" :key="rule.name" style="display:flex;align-items:center;gap:var(--space-3)"><RuleServiceIcon :rule="rule" :source="source"/><span>{{rule.name}}</span></div></div>'})};

export const Deferred={render:()=>({components:{RuleServiceIcon},setup:()=>({source,rule:{name:'Below viewport',presetIds:['youtube']}}),template:'<div><div style="height:calc(var(--space-12)*50)"></div><RuleServiceIcon :rule="rule" :source="source"/></div>'})};

export const DeferredMonochrome={render:()=>({components:{RuleServiceIcon},setup:()=>({source,rule:{name:'Below viewport monochrome',presetIds:['vk']}}),template:'<div><div style="height:calc(var(--space-12)*50)"></div><RuleServiceIcon :rule="rule" :source="source"/></div>'})};

import SectionHelp from '../components/SectionHelp.vue';
export default {title:'Components/Section help',component:SectionHelp,args:{page:'Подключения'}};
export const Connections={render:args=>({components:{SectionHelp},setup:()=>({args}),template:'<div style="display:flex;align-items:center;gap:var(--space-2)"><h1>Gateways</h1><SectionHelp v-bind="args" /></div>'})};
export const Routes={...Connections,args:{page:'Маршруты'}};
export const Overview={...Connections,args:{page:'Обзор'}};

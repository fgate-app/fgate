import AppMeter from '../components/AppMeter.vue';
export default {title:'Components/Meter',component:AppMeter,args:{value:50,max:100,label:'Gateway traffic'},argTypes:{value:{control:'number'},max:{control:'number'}},parameters:{docs:{description:{component:'Quantity bar used by Top Gateways (proxy-track). Rounded track with a square internal fill edge.'}}},render:args=>({components:{AppMeter},setup:()=>({args}),template:'<div style="width:100%;max-width:600px"><AppMeter v-bind="args"/></div>'})};
export const Empty={args:{value:0}};
export const Half={};
export const Complete={args:{value:100}};
export const Traffic={args:{value:512,max:2048,valueText:'512 MB'}};
export const Overflow={args:{value:150}};
export const Negative={args:{value:-10}};
export const InvalidMaximum={args:{value:0,max:0}};
